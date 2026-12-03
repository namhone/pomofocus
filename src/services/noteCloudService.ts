import { supabase } from '../lib/supabase';
import { Note, NotePatch } from '../types/notes';
import { db } from '../db';

export type PatchCloudNoteResult =
  | { status: 'patched'; note: Note }
  | { status: 'not_found' }
  | { status: 'conflict'; remoteNote: Note; conflictingFields: ('title' | 'contentMarkdown')[] }
  | { status: 'offline'; error?: unknown };

export class NoteCloudService {
  static mapCloudRow(cn: any, fallbackUserId: string): Note {
    return {
      id: cn.id,
      userId: cn.user_id || fallbackUserId,
      title: cn.title ?? '',
      contentMarkdown: cn.content_markdown || '',
      linkedTaskId: cn.linked_task_id || null,
      linkedProjectId: cn.linked_project_id || null,
      createdAt: new Date(cn.created_at).getTime(),
      updatedAt: new Date(cn.updated_at).getTime(),
      deletedAt: cn.deleted_at ? new Date(cn.deleted_at).getTime() : null,
      synced: true
    };
  }

  /**
   * Đồng bộ toàn diện danh sách ghi chú từ Supabase Cloud
   */
  static async syncFromCloud(userId: string): Promise<Note[]> {
    if (!userId) {
      return await db.notes.toArray();
    }

    try {
      const { data: cloudNotes, error } = await supabase
        .from('notes')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      const localNotes = await db.notes.toArray();

      if (!error && Array.isArray(cloudNotes)) {
        for (const cn of cloudNotes) {
          const cloudUpdatedAt = new Date(cn.updated_at).getTime();
          const cloudDeletedAt = cn.deleted_at ? new Date(cn.deleted_at).getTime() : null;
          const localNote = await db.notes.get(cn.id);

          // Respect updatedAt: do not overwrite newer local updates blindly with older cloud records
          if (localNote && localNote.updatedAt > cloudUpdatedAt) {
            this.upsertNote(localNote, userId).catch(() => {});
            continue;
          }

          const mappedNote: Note = {
            id: cn.id,
            userId,
            title: cn.title,
            contentMarkdown: cn.content_markdown || '',
            linkedTaskId: cn.linked_task_id || null,
            linkedProjectId: cn.linked_project_id || null,
            createdAt: new Date(cn.created_at).getTime(),
            updatedAt: cloudUpdatedAt,
            deletedAt: cloudDeletedAt,
            synced: true
          };
          await db.notes.put(mappedNote);
        }
      }

      // Đẩy các ghi chú cục bộ chưa có trên Cloud hoặc mới hơn Cloud lên Cloud
      if (Array.isArray(cloudNotes)) {
        for (const ln of localNotes) {
          if (ln.userId === userId || !ln.userId || ln.userId === 'guest') {
            const existingCloud = cloudNotes.find((cn: any) => cn.id === ln.id);
            if (!existingCloud) {
              this.upsertNote({ ...ln, userId }, userId).catch(() => {});
            } else {
              const cloudUpdatedAt = new Date(existingCloud.updated_at).getTime();
              if (ln.updatedAt > cloudUpdatedAt) {
                this.upsertNote({ ...ln, userId }, userId).catch(() => {});
              }
            }
          }
        }
      }

      return await db.notes.toArray();
    } catch (err) {
      console.warn('[NoteCloudService] Lỗi đồng bộ đám mây, sử dụng bộ nhớ đệm cục bộ:', err);
      return await db.notes.toArray();
    }
  }

  /**
   * Alias tương thích cho đồng bộ ghi chú với Supabase Cloud
   */
  static async syncNotesWithCloud(userId: string): Promise<Note[]> {
    return this.syncFromCloud(userId);
  }

  /**
   * Cập nhật đúng các trường bị thay đổi (Field-level patch) + kiểm tra xung đột updated_at (POMO-01)
   */
  static async patchNoteFields(
    noteId: string,
    userId: string,
    patch: NotePatch,
    expectedUpdatedAt: number,
    nextUpdatedAt: number,
    baseSnapshot?: { title?: string; contentMarkdown?: string }
  ): Promise<PatchCloudNoteResult> {
    if (!userId) return { status: 'offline' };

    const cloudPatch: Record<string, any> = {
      updated_at: new Date(nextUpdatedAt).toISOString()
    };
    if (patch.title !== undefined) cloudPatch.title = patch.title;
    if (patch.contentMarkdown !== undefined) cloudPatch.content_markdown = patch.contentMarkdown;
    if (patch.linkedTaskId !== undefined) cloudPatch.linked_task_id = patch.linkedTaskId || null;
    if (patch.linkedProjectId !== undefined) cloudPatch.linked_project_id = patch.linkedProjectId || null;
    if (patch.deletedAt !== undefined) {
      cloudPatch.deleted_at = patch.deletedAt ? new Date(patch.deletedAt).toISOString() : null;
    }

    try {
      const { data: remoteRow, error: fetchError } = await supabase
        .from('notes')
        .select('*')
        .eq('id', noteId)
        .eq('user_id', userId)
        .maybeSingle();

      if (fetchError) {
        return { status: 'offline', error: fetchError };
      }

      if (!remoteRow) {
        return { status: 'not_found' };
      }

      const remoteNote = this.mapCloudRow(remoteRow, userId);

      if (expectedUpdatedAt > 0 && remoteNote.updatedAt > expectedUpdatedAt) {
        const conflictingFields: ('title' | 'contentMarkdown')[] = [];
        if (patch.title !== undefined) {
          const remoteTitleChanged = baseSnapshot?.title === undefined
            ? remoteNote.title !== patch.title
            : remoteNote.title !== baseSnapshot.title && remoteNote.title !== patch.title;
          if (remoteTitleChanged) conflictingFields.push('title');
        }
        if (patch.contentMarkdown !== undefined) {
          const remoteContentChanged = baseSnapshot?.contentMarkdown === undefined
            ? remoteNote.contentMarkdown !== patch.contentMarkdown
            : remoteNote.contentMarkdown !== baseSnapshot.contentMarkdown && remoteNote.contentMarkdown !== patch.contentMarkdown;
          if (remoteContentChanged) conflictingFields.push('contentMarkdown');
        }

        if (conflictingFields.length > 0) {
          return { status: 'conflict', remoteNote, conflictingFields };
        }
      }

      const { data: updatedRow, error: updateError } = await supabase
        .from('notes')
        .update(cloudPatch)
        .eq('id', noteId)
        .eq('user_id', userId);

      if (updateError) {
        return { status: 'offline', error: updateError };
      }

      const mergedRow = Array.isArray(updatedRow) ? updatedRow[0] : updatedRow;
      const mergedNote: Note = mergedRow?.id
        ? this.mapCloudRow(mergedRow, userId)
        : {
            ...remoteNote,
            ...patch,
            updatedAt: nextUpdatedAt,
            synced: true
          };

      return { status: 'patched', note: mergedNote };
    } catch (err) {
      console.warn('[NoteCloudService] Lỗi field-level patch trên Cloud:', err);
      return { status: 'offline', error: err };
    }
  }

  /**
   * Lưu hoặc tạo mới Ghi chú trực tiếp lên Supabase Cloud
   */
  static async upsertNote(note: Note, userId: string): Promise<void> {
    if (!userId) return;
    try {
      const payload = {
        id: note.id,
        user_id: userId,
        title: note.title,
        content_markdown: note.contentMarkdown,
        linked_task_id: note.linkedTaskId || null,
        linked_project_id: note.linkedProjectId || null,
        created_at: new Date(note.createdAt).toISOString(),
        updated_at: new Date(note.updatedAt).toISOString(),
        deleted_at: note.deletedAt ? new Date(note.deletedAt).toISOString() : null
      };

      await supabase.from('notes').upsert(payload, { onConflict: 'id' });
    } catch (err) {
      console.warn('[NoteCloudService] Ghi note lên Cloud thất bại:', err);
    }
  }

  /**
   * Xóa Ghi chú trên Supabase Cloud
   */
  static async deleteNote(noteId: string, userId: string): Promise<void> {
    if (!userId) return;
    try {
      await supabase.from('notes').delete().eq('id', noteId);
    } catch (err) {
      console.warn('[NoteCloudService] Xóa note trên Cloud thất bại:', err);
    }
  }
}
