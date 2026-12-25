import { create } from 'zustand';
import { db } from '../db';
import { Note, NoteConflict, NoteDirtyFields, NotePatch, NoteSaveStatus } from '../types/notes';
import { NoteCloudService } from '../services/noteCloudService';
import { useAuthStore } from './useAuthStore';
import { generateUUID } from '../utils/uuid';
import { publishCrossTabSync, subscribeCrossTabSync } from '../utils/crossTabSync';

interface NoteStoreState {
  notes: Note[];
  activeNoteId: string | null;
  saveStatus: NoteSaveStatus;
  isLoading: boolean;
  dirtyFieldsByNoteId: Record<string, NoteDirtyFields>;
  baseUpdatedAtByNoteId: Record<string, number>;
  baseSnapshotsByNoteId: Record<string, { title: string; contentMarkdown: string }>;
  conflictsByNoteId: Record<string, NoteConflict>;

  // Actions
  loadNotes: () => Promise<void>;
  createNote: (title?: string, linkedTaskId?: string | null) => Promise<Note>;
  updateNoteTitle: (id: string, title: string) => void;
  updateNoteBody: (id: string, contentMarkdown: string) => void;
  updateNoteContent: (id: string, contentMarkdown: string, title?: string) => void;
  saveNow: (id?: string) => Promise<void>;
  resolveConflict: (noteId: string, resolution: 'keep_local' | 'accept_remote') => Promise<void>;
  deleteNote: (id: string, hardDelete?: boolean) => Promise<void>;
  setActiveNoteId: (id: string | null) => void;
  unlinkDeletedTask: (taskId: string) => Promise<void>;
}

const perNoteDebounceTimers: Record<string, ReturnType<typeof setTimeout>> = {};
const pendingNoteSaves = new Map<string, Promise<void>>();

function clearNoteDebounce(noteId: string) {
  if (perNoteDebounceTimers[noteId]) {
    clearTimeout(perNoteDebounceTimers[noteId]);
    delete perNoteDebounceTimers[noteId];
  }
}

function buildBaselineMaps(notes: Note[]) {
  const baseUpdatedAtByNoteId: Record<string, number> = {};
  const baseSnapshotsByNoteId: Record<string, { title: string; contentMarkdown: string }> = {};
  for (const n of notes) {
    baseUpdatedAtByNoteId[n.id] = n.updatedAt || 0;
    baseSnapshotsByNoteId[n.id] = {
      title: n.title,
      contentMarkdown: n.contentMarkdown
    };
  }
  return { baseUpdatedAtByNoteId, baseSnapshotsByNoteId };
}

function detectConflictingFields(
  dirty: NoteDirtyFields,
  localDraft: Note,
  remoteNote: Note,
  baseSnapshot?: { title: string; contentMarkdown: string }
): ('title' | 'contentMarkdown')[] {
  const conflicts: ('title' | 'contentMarkdown')[] = [];
  if (dirty.title) {
    const remoteChanged = baseSnapshot
      ? remoteNote.title !== baseSnapshot.title && remoteNote.title !== localDraft.title
      : remoteNote.title !== localDraft.title;
    if (remoteChanged) conflicts.push('title');
  }
  if (dirty.contentMarkdown) {
    const remoteChanged = baseSnapshot
      ? remoteNote.contentMarkdown !== baseSnapshot.contentMarkdown &&
        remoteNote.contentMarkdown !== localDraft.contentMarkdown
      : remoteNote.contentMarkdown !== localDraft.contentMarkdown;
    if (remoteChanged) conflicts.push('contentMarkdown');
  }
  return conflicts;
}

export const useNoteStore = create<NoteStoreState>((set, get) => ({
  notes: [],
  activeNoteId: null,
  saveStatus: 'saved',
  isLoading: false,
  dirtyFieldsByNoteId: {},
  baseUpdatedAtByNoteId: {},
  baseSnapshotsByNoteId: {},
  conflictsByNoteId: {},

  loadNotes: async () => {
    set({ isLoading: true });
    try {
      const currentUserId = useAuthStore.getState().user?.id || 'guest';
      let allNotes: Note[] = [];
      try {
        allNotes = await db.notes.where('userId').equals(currentUserId).toArray();
        if (allNotes.length === 0 && currentUserId === 'guest') {
          const legacy = await db.notes.filter((n) => !n.userId || n.userId === 'guest').toArray();
          if (legacy.length > 0) allNotes = legacy;
        }
      } catch {
        allNotes = (await db.notes.toArray()).filter((n) => (n.userId || 'guest') === currentUserId);
      }

      // 30-day GC check: purge permanently deleted items older than 30 days
      const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const expiredNoteIds = allNotes.filter((n) => n.deletedAt && n.deletedAt < thirtyDaysAgo).map((n) => n.id);
      if (expiredNoteIds.length > 0) {
        await db.notes.bulkDelete(expiredNoteIds).catch(() => {});
        allNotes = allNotes.filter((n) => !expiredNoteIds.includes(n.id));
      }

      // Filter out tombstoned notes
      const activeNotes = allNotes.filter((n) => !n.deletedAt || n.deletedAt <= 0);
      const sorted = activeNotes.sort((a, b) => b.updatedAt - a.updatedAt);

      if (sorted.length === 0 && currentUserId !== 'guest') {
        const cloudNotes = await NoteCloudService.syncFromCloud(currentUserId);
        if (useAuthStore.getState().user?.id !== currentUserId) return;
        const notes = cloudNotes
          .filter((note) => note.userId === currentUserId && !note.deletedAt)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        const baselines = buildBaselineMaps(notes);
        set({
          notes,
          activeNoteId: notes[0]?.id || null,
          isLoading: false,
          saveStatus: 'saved',
          ...baselines
        });
        return;
      }

      if (sorted.length === 0) {
        // Khởi tạo ghi chú mẫu ban đầu nếu cơ sở dữ liệu trống
        const defaultNote: Note = {
          id: generateUUID(),
          userId: currentUserId,
          title: 'Ý tưởng tập trung hôm nay',
          contentMarkdown: `# Chào mừng bạn đến với Không gian ghi chú!\n\n- [x] Thiết lập Pomodoro Timer\n- [ ] Lập kế hoạch 3 việc quan trọng nhất hôm nay\n- [ ] Dành 25 phút tập trung không xao nhãng\n\n> *"Tập trung là nghệ thuật biết từ chối 1000 điều tốt khác."*`,
          linkedTaskId: null,
          linkedProjectId: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          deletedAt: null
        };
        await db.notes.add(defaultNote);
        const baselines = buildBaselineMaps([defaultNote]);
        set({
          notes: [defaultNote],
          activeNoteId: defaultNote.id,
          isLoading: false,
          saveStatus: 'saved',
          ...baselines
        });
      } else {
        const userId = useAuthStore.getState().user?.id;
        if (userId) {
          NoteCloudService.syncFromCloud(userId)
            .then((cloudNotes) => {
              if (useAuthStore.getState().user?.id !== userId) return;
              const activeCloudNotes = cloudNotes
                .filter((n) => n.userId === userId && (!n.deletedAt || n.deletedAt <= 0))
                .sort((a, b) => b.updatedAt - a.updatedAt);
              if (activeCloudNotes.length > 0) {
                const { dirtyFieldsByNoteId } = get();
                const mergedNotes = activeCloudNotes.map((cn) => {
                  const dirty = dirtyFieldsByNoteId[cn.id];
                  if (!dirty || (!dirty.title && !dirty.contentMarkdown)) return cn;
                  const local = get().notes.find((ln) => ln.id === cn.id);
                  if (!local) return cn;
                  return {
                    ...cn,
                    title: dirty.title ? local.title : cn.title,
                    contentMarkdown: dirty.contentMarkdown ? local.contentMarkdown : cn.contentMarkdown
                  };
                });
                const baselines = buildBaselineMaps(activeCloudNotes);
                set({
                  notes: mergedNotes,
                  activeNoteId: get().activeNoteId || mergedNotes[0].id,
                  ...baselines
                });
              }
            })
            .catch((err) => console.warn('Lỗi đồng bộ Notes từ Cloud:', err));
        }

        const baselines = buildBaselineMaps(sorted);
        set({
          notes: sorted,
          activeNoteId: sorted[0].id,
          isLoading: false,
          saveStatus: 'saved',
          ...baselines
        });
      }
    } catch (err) {
      console.warn('Lỗi khi tải ghi chú từ IndexedDB:', err);
      set({ isLoading: false, saveStatus: 'error' });
    }
  },

  createNote: async (title = 'Ghi chú mới', linkedTaskId = null) => {
    const now = Date.now();
    const currentUserId = useAuthStore.getState().user?.id || 'guest';
    const newNote: Note = {
      id: generateUUID(),
      userId: currentUserId,
      title: title.trim(),
      contentMarkdown: '',
      linkedTaskId,
      linkedProjectId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };

    try {
      await db.notes.add(newNote);
      const userId = useAuthStore.getState().user?.id;
      if (userId) {
        NoteCloudService.upsertNote(newNote, userId).catch((err) => console.warn('Lỗi lưu Note lên Cloud:', err));
      }
      set((state) => ({
        notes: [newNote, ...state.notes],
        activeNoteId: newNote.id,
        saveStatus: 'saved',
        baseUpdatedAtByNoteId: { ...state.baseUpdatedAtByNoteId, [newNote.id]: now },
        baseSnapshotsByNoteId: {
          ...state.baseSnapshotsByNoteId,
          [newNote.id]: { title: newNote.title, contentMarkdown: newNote.contentMarkdown }
        }
      }));
      publishCrossTabSync('NOTES_SYNC', { action: 'create', note: newNote, userId: currentUserId });
      return newNote;
    } catch (err) {
      console.warn('Lỗi khi tạo ghi chú mới:', err);
      set({ saveStatus: 'error' });
      throw err;
    }
  },

  updateNoteTitle: (id: string, title: string) => {
    const now = Date.now();
    const prevNote = get().notes.find((n) => n.id === id);
    if (!prevNote) return;

    set((state) => {
      const existingBaseUpdatedAt = state.baseUpdatedAtByNoteId[id] ?? prevNote.updatedAt;
      const existingBaseSnap = state.baseSnapshotsByNoteId[id] ?? {
        title: prevNote.title,
        contentMarkdown: prevNote.contentMarkdown
      };
      return {
        saveStatus: 'saving',
        baseUpdatedAtByNoteId: { ...state.baseUpdatedAtByNoteId, [id]: existingBaseUpdatedAt },
        baseSnapshotsByNoteId: { ...state.baseSnapshotsByNoteId, [id]: existingBaseSnap },
        dirtyFieldsByNoteId: {
          ...state.dirtyFieldsByNoteId,
          [id]: { ...(state.dirtyFieldsByNoteId[id] || {}), title: true }
        },
        notes: state.notes.map((n) => (n.id === id ? { ...n, title, updatedAt: now } : n))
      };
    });

    clearNoteDebounce(id);
    perNoteDebounceTimers[id] = setTimeout(() => {
      get().saveNow(id);
    }, 400);
  },

  updateNoteBody: (id: string, contentMarkdown: string) => {
    const now = Date.now();
    const prevNote = get().notes.find((n) => n.id === id);
    if (!prevNote) return;

    set((state) => {
      const existingBaseUpdatedAt = state.baseUpdatedAtByNoteId[id] ?? prevNote.updatedAt;
      const existingBaseSnap = state.baseSnapshotsByNoteId[id] ?? {
        title: prevNote.title,
        contentMarkdown: prevNote.contentMarkdown
      };
      return {
        saveStatus: 'saving',
        baseUpdatedAtByNoteId: { ...state.baseUpdatedAtByNoteId, [id]: existingBaseUpdatedAt },
        baseSnapshotsByNoteId: { ...state.baseSnapshotsByNoteId, [id]: existingBaseSnap },
        dirtyFieldsByNoteId: {
          ...state.dirtyFieldsByNoteId,
          [id]: { ...(state.dirtyFieldsByNoteId[id] || {}), contentMarkdown: true }
        },
        notes: state.notes.map((n) => (n.id === id ? { ...n, contentMarkdown, updatedAt: now } : n))
      };
    });

    clearNoteDebounce(id);
    perNoteDebounceTimers[id] = setTimeout(() => {
      get().saveNow(id);
    }, 400);
  },

  updateNoteContent: (id: string, contentMarkdown: string, title?: string) => {
    const now = Date.now();
    const prevNote = get().notes.find((n) => n.id === id);

    set((state) => {
      const target = state.notes.find((n) => n.id === id);
      const prevDirty = state.dirtyFieldsByNoteId[id] || {};
      const bodyChanged = !target || target.contentMarkdown !== contentMarkdown;
      const trimmedTitle = title !== undefined ? title.trim() : undefined;
      const titleChanged = trimmedTitle !== undefined && (!target || target.title !== trimmedTitle);

      const nextDirty: NoteDirtyFields = {
        ...prevDirty,
        ...(bodyChanged ? { contentMarkdown: true } : {}),
        ...(titleChanged ? { title: true } : {})
      };
      if (!nextDirty.title && !nextDirty.contentMarkdown) {
        nextDirty.contentMarkdown = true;
      }

      const existingBaseUpdatedAt = state.baseUpdatedAtByNoteId[id] ?? prevNote?.updatedAt ?? 0;
      const existingBaseSnap =
        state.baseSnapshotsByNoteId[id] ??
        (prevNote ? { title: prevNote.title, contentMarkdown: prevNote.contentMarkdown } : { title: '', contentMarkdown: '' });

      return {
        saveStatus: 'saving',
        baseUpdatedAtByNoteId: { ...state.baseUpdatedAtByNoteId, [id]: existingBaseUpdatedAt },
        baseSnapshotsByNoteId: { ...state.baseSnapshotsByNoteId, [id]: existingBaseSnap },
        dirtyFieldsByNoteId: {
          ...state.dirtyFieldsByNoteId,
          [id]: nextDirty
        },
        notes: state.notes.map((n) => {
          if (n.id === id) {
            return {
              ...n,
              contentMarkdown,
              title: trimmedTitle !== undefined ? trimmedTitle : n.title,
              updatedAt: now
            };
          }
          return n;
        })
      };
    });

    clearNoteDebounce(id);
    perNoteDebounceTimers[id] = setTimeout(() => {
      get().saveNow(id);
    }, 400);
  },

  saveNow: async (id?: string) => {
    const targetId = id || get().activeNoteId;
    if (!targetId) return;

    // Blur, autosave and explicit save can all arrive while a request is pending.
    const pending = pendingNoteSaves.get(targetId);
    if (pending) {
      await pending;
      return get().saveNow(targetId);
    }

    const saving = (async () => {

    clearNoteDebounce(targetId);

    const note = get().notes.find((n) => n.id === targetId);
    if (!note) return;
    const ownerId = useAuthStore.getState().user?.id || 'guest';
    const isCurrentNote = () => (useAuthStore.getState().user?.id || 'guest') === ownerId &&
      get().notes.some((n) => n.id === targetId);

    const dirty: NoteDirtyFields = get().dirtyFieldsByNoteId[targetId] || {};
    const baseUpdatedAt = get().baseUpdatedAtByNoteId[targetId] ?? 0;
    const baseSnapshot = get().baseSnapshotsByNoteId[targetId];

    // Build strict field-level patch: only include fields modified in THIS tab
    const patch: NotePatch = {};
    if (dirty.title) patch.title = note.title.trim();
    if (dirty.contentMarkdown) patch.contentMarkdown = note.contentMarkdown;
    if (patch.title === undefined && patch.contentMarkdown === undefined) {
      set({ saveStatus: 'saved' });
      return;
    }

    const nextUpdatedAt = Math.max(Date.now(), baseUpdatedAt + 1);

    try {
      const existingLocal = await db.notes.get(targetId);
      if (!isCurrentNote()) return;

      // Local multi-tab conflict check against IndexedDB before writing
      if (existingLocal && baseUpdatedAt > 0 && existingLocal.updatedAt > baseUpdatedAt) {
        const conflictingFields = detectConflictingFields(dirty, note, existingLocal, baseSnapshot);
        if (conflictingFields.length > 0) {
          set((state) => ({
            saveStatus: 'conflict',
            conflictsByNoteId: {
              ...state.conflictsByNoteId,
              [targetId]: {
                noteId: targetId,
                localNote: note,
                remoteNote: existingLocal,
                conflictingFields,
                detectedAt: Date.now()
              }
            }
          }));
          return;
        }
      }

      const finalLocalMerged: Note = existingLocal
        ? {
            ...existingLocal,
            ...patch,
            updatedAt: nextUpdatedAt
          }
        : {
            ...note,
            ...patch,
            updatedAt: nextUpdatedAt
          };

      if (existingLocal) {
        await db.notes.update(targetId, { ...patch, updatedAt: nextUpdatedAt });
      } else {
        await db.notes.put(finalLocalMerged);
      }

      let syncedNote = finalLocalMerged;
      const userId = useAuthStore.getState().user?.id;
      if (userId) {
        const cloudRes = await NoteCloudService.patchNoteFields(
          targetId,
          userId,
          patch,
          baseUpdatedAt,
          nextUpdatedAt,
          baseSnapshot
        );
        if (!isCurrentNote()) return;

        if (cloudRes.status === 'offline') {
          // Keep the dirty patch for retry; a local write is not a cloud acknowledgement.
          set({ saveStatus: 'error' });
          return;
        }

        if (cloudRes.status === 'conflict') {
          set((state) => ({
            saveStatus: 'conflict',
            conflictsByNoteId: {
              ...state.conflictsByNoteId,
              [targetId]: {
                noteId: targetId,
                localNote: note,
                remoteNote: cloudRes.remoteNote,
                conflictingFields: cloudRes.conflictingFields,
                detectedAt: Date.now()
              }
            }
          }));
          return;
        }

        if (cloudRes.status === 'not_found') {
          await NoteCloudService.upsertNote(finalLocalMerged, userId);
        } else if (cloudRes.status === 'patched') {
          syncedNote = cloudRes.note;
          await db.notes.put(syncedNote);
        }
      }

      set((state) => {
        const current = state.notes.find((n) => n.id === targetId);
        if (!current) return state;
        // A completed request acknowledges its snapshot, not subsequent typing.
        const currentDirty = state.dirtyFieldsByNoteId[targetId] || {};
        const remainingDirty: NoteDirtyFields = {
          ...(currentDirty.title && (!dirty.title || current.title !== note.title) ? { title: true } : {}),
          ...(currentDirty.contentMarkdown && (!dirty.contentMarkdown || current.contentMarkdown !== note.contentMarkdown)
            ? { contentMarkdown: true } : {})
        };
        const nextDirtyMap = { ...state.dirtyFieldsByNoteId };
        delete nextDirtyMap[targetId];
        const hasRemainingChanges = !!(remainingDirty.title || remainingDirty.contentMarkdown);
        if (hasRemainingChanges) nextDirtyMap[targetId] = remainingDirty;
        const nextConflicts = { ...state.conflictsByNoteId };
        delete nextConflicts[targetId];
        return {
          saveStatus: hasRemainingChanges ? 'saving' : 'saved',
          dirtyFieldsByNoteId: nextDirtyMap,
          conflictsByNoteId: nextConflicts,
          baseUpdatedAtByNoteId: {
            ...state.baseUpdatedAtByNoteId,
            [targetId]: syncedNote.updatedAt
          },
          baseSnapshotsByNoteId: {
            ...state.baseSnapshotsByNoteId,
            [targetId]: {
              title: syncedNote.title,
              contentMarkdown: syncedNote.contentMarkdown
            }
          },
          notes: state.notes.map((n) => (n.id === targetId ? {
            ...syncedNote,
            ...(remainingDirty.title ? { title: current.title } : {}),
            ...(remainingDirty.contentMarkdown ? { contentMarkdown: current.contentMarkdown } : {})
          } : n))
        };
      });

      publishCrossTabSync('NOTES_SYNC', {
        action: 'patch',
        noteId: targetId,
        patch,
        updatedAt: syncedNote.updatedAt,
        note: syncedNote,
        userId: userId || 'guest'
      });
    } catch (err) {
      console.error('Lỗi khi lưu ghi chú vào IndexedDB:', err);
      set({ saveStatus: 'error' });
    }
    })();
    pendingNoteSaves.set(targetId, saving);
    try {
      await saving;
    } finally {
      if (pendingNoteSaves.get(targetId) === saving) pendingNoteSaves.delete(targetId);
    }
  },

  resolveConflict: async (noteId: string, resolution: 'keep_local' | 'accept_remote') => {
    const conflict = get().conflictsByNoteId[noteId];
    if (!conflict) return;

    if (resolution === 'accept_remote') {
      await db.notes.put(conflict.remoteNote).catch(() => {});
      set((state) => {
        const nextDirty = { ...state.dirtyFieldsByNoteId };
        delete nextDirty[noteId];
        const nextConflicts = { ...state.conflictsByNoteId };
        delete nextConflicts[noteId];
        return {
          saveStatus: 'saved',
          dirtyFieldsByNoteId: nextDirty,
          conflictsByNoteId: nextConflicts,
          baseUpdatedAtByNoteId: {
            ...state.baseUpdatedAtByNoteId,
            [noteId]: conflict.remoteNote.updatedAt
          },
          baseSnapshotsByNoteId: {
            ...state.baseSnapshotsByNoteId,
            [noteId]: {
              title: conflict.remoteNote.title,
              contentMarkdown: conflict.remoteNote.contentMarkdown
            }
          },
          notes: state.notes.map((n) => (n.id === noteId ? conflict.remoteNote : n))
        };
      });
      return;
    }

    // keep_local: rebase version timestamp onto remoteNote so the subsequent save succeeds cleanly
    set((state) => {
      const nextConflicts = { ...state.conflictsByNoteId };
      delete nextConflicts[noteId];
      const dirty = state.dirtyFieldsByNoteId[noteId] || {};
      const localDraft = state.notes.find((n) => n.id === noteId) || conflict.localNote;
      return {
        conflictsByNoteId: nextConflicts,
        notes: state.notes.map((n) => n.id === noteId ? {
          ...conflict.remoteNote,
          ...(dirty.title ? { title: localDraft.title } : {}),
          ...(dirty.contentMarkdown ? { contentMarkdown: localDraft.contentMarkdown } : {})
        } : n),
        baseUpdatedAtByNoteId: {
          ...state.baseUpdatedAtByNoteId,
          [noteId]: conflict.remoteNote.updatedAt
        },
        baseSnapshotsByNoteId: {
          ...state.baseSnapshotsByNoteId,
          [noteId]: {
            title: conflict.remoteNote.title,
            contentMarkdown: conflict.remoteNote.contentMarkdown
          }
        },
        dirtyFieldsByNoteId: {
          ...state.dirtyFieldsByNoteId,
          [noteId]: dirty
        }
      };
    });
    await get().saveNow(noteId);
  },

  deleteNote: async (id: string, hardDelete = false) => {
    try {
      clearNoteDebounce(id);
      const now = Date.now();
      if (hardDelete) {
        await db.notes.delete(id);
      } else {
        await db.notes.update(id, { deletedAt: now, updatedAt: now });
      }

      const userId = useAuthStore.getState().user?.id;
      if (userId) {
        NoteCloudService.deleteNote(id, userId).catch((err) => console.warn('Lỗi xóa Note trên Cloud:', err));
      }

      set((state) => {
        const remaining = state.notes.filter((n) => n.id !== id);
        const nextActive = state.activeNoteId === id ? remaining[0]?.id || null : state.activeNoteId;
        const nextDirty = { ...state.dirtyFieldsByNoteId };
        delete nextDirty[id];
        const nextConflicts = { ...state.conflictsByNoteId };
        delete nextConflicts[id];
        return {
          notes: remaining,
          activeNoteId: nextActive,
          saveStatus: 'saved',
          dirtyFieldsByNoteId: nextDirty,
          conflictsByNoteId: nextConflicts
        };
      });

      publishCrossTabSync('NOTES_SYNC', { action: 'delete', noteId: id, userId: userId || 'guest' });
    } catch (err) {
      console.error('Lỗi khi xóa ghi chú:', err);
      set({ saveStatus: 'error' });
    }
  },

  setActiveNoteId: (id: string | null) => {
    const currentActiveId = get().activeNoteId;
    if (currentActiveId && currentActiveId !== id) {
      get().saveNow(currentActiveId);
    }
    set({ activeNoteId: id });
  },

  unlinkDeletedTask: async (taskId: string) => {
    try {
      const linkedNotes = await db.notes.where('linkedTaskId').equals(taskId).toArray();
      for (const note of linkedNotes) {
        await db.notes.update(note.id, { linkedTaskId: null, updatedAt: Date.now() });
      }
      set((state) => ({
        notes: state.notes.map((n) => (n.linkedTaskId === taskId ? { ...n, linkedTaskId: null } : n))
      }));
    } catch {
      // Ignore
    }
  }
}));

if (typeof window !== 'undefined') {
  (window as unknown as { useNoteStore: typeof useNoteStore }).useNoteStore = useNoteStore;

  subscribeCrossTabSync('NOTES_SYNC', (payload) => {
    if (!payload) return;
    const currentUserId = useAuthStore.getState().user?.id || 'guest';
    if (payload.userId && payload.userId !== currentUserId) return;

    const state = useNoteStore.getState();

    if (payload.action === 'create' && payload.note) {
      if (!state.notes.some((n) => n.id === payload.note.id)) {
        useNoteStore.setState((s) => ({
          notes: [payload.note, ...s.notes],
          baseUpdatedAtByNoteId: { ...s.baseUpdatedAtByNoteId, [payload.note.id]: payload.note.updatedAt },
          baseSnapshotsByNoteId: {
            ...s.baseSnapshotsByNoteId,
            [payload.note.id]: {
              title: payload.note.title,
              contentMarkdown: payload.note.contentMarkdown
            }
          }
        }));
      }
      return;
    }

    if (payload.action === 'delete' && payload.noteId) {
      clearNoteDebounce(payload.noteId);
      useNoteStore.setState((s) => {
        const remaining = s.notes.filter((n) => n.id !== payload.noteId);
        const dirtyFieldsByNoteId = { ...s.dirtyFieldsByNoteId };
        const baseUpdatedAtByNoteId = { ...s.baseUpdatedAtByNoteId };
        const baseSnapshotsByNoteId = { ...s.baseSnapshotsByNoteId };
        const conflictsByNoteId = { ...s.conflictsByNoteId };
        delete dirtyFieldsByNoteId[payload.noteId];
        delete baseUpdatedAtByNoteId[payload.noteId];
        delete baseSnapshotsByNoteId[payload.noteId];
        delete conflictsByNoteId[payload.noteId];
        return {
          notes: remaining,
          dirtyFieldsByNoteId, baseUpdatedAtByNoteId, baseSnapshotsByNoteId, conflictsByNoteId,
          activeNoteId: s.activeNoteId === payload.noteId ? remaining[0]?.id || null : s.activeNoteId
        };
      });
      return;
    }

    if (payload.action === 'patch' && payload.noteId && payload.patch) {
      const localNote = state.notes.find((n) => n.id === payload.noteId);
      if (!localNote) return;
      const dirty = state.dirtyFieldsByNoteId[payload.noteId] || {};
      const patch = payload.patch as NotePatch;

      const overlappingFields: ('title' | 'contentMarkdown')[] = [];
      if (dirty.title && patch.title !== undefined && patch.title !== localNote.title) {
        overlappingFields.push('title');
      }
      if (
        dirty.contentMarkdown &&
        patch.contentMarkdown !== undefined &&
        patch.contentMarkdown !== localNote.contentMarkdown
      ) {
        overlappingFields.push('contentMarkdown');
      }

      if (overlappingFields.length > 0) {
        const remoteNote: Note = payload.note || { ...localNote, ...patch, updatedAt: payload.updatedAt || Date.now() };
        useNoteStore.setState((s) => ({
          saveStatus: 'conflict',
          conflictsByNoteId: {
            ...s.conflictsByNoteId,
            [payload.noteId]: {
              noteId: payload.noteId,
              localNote,
              remoteNote,
              conflictingFields: overlappingFields,
              detectedAt: Date.now()
            }
          }
        }));
        return;
      }

      // Disjoint fields: apply remote changes silently while preserving local dirty fields
      const mergedNote: Note = {
        ...localNote,
        ...(patch.title !== undefined && !dirty.title ? { title: patch.title } : {}),
        ...(patch.contentMarkdown !== undefined && !dirty.contentMarkdown ? { contentMarkdown: patch.contentMarkdown } : {}),
        updatedAt: payload.updatedAt || Date.now()
      };

      const prevSnap = state.baseSnapshotsByNoteId[payload.noteId] || {
        title: localNote.title,
        contentMarkdown: localNote.contentMarkdown
      };

      useNoteStore.setState((s) => ({
        notes: s.notes.map((n) => (n.id === payload.noteId ? mergedNote : n)),
        baseUpdatedAtByNoteId: {
          ...s.baseUpdatedAtByNoteId,
          [payload.noteId]: mergedNote.updatedAt
        },
        baseSnapshotsByNoteId: {
          ...s.baseSnapshotsByNoteId,
          [payload.noteId]: {
            title: patch.title !== undefined && !dirty.title ? patch.title : prevSnap.title,
            contentMarkdown:
              patch.contentMarkdown !== undefined && !dirty.contentMarkdown
                ? patch.contentMarkdown
                : prevSnap.contentMarkdown
          }
        }
      }));
    }
  });
}
