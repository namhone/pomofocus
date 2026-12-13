import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db';
import { useNoteStore } from '../../src/stores/useNoteStore';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { NoteCloudService, PatchCloudNoteResult } from '../../src/services/noteCloudService';
import { Note } from '../../src/types/notes';
import { subscribeCrossTabSync } from '../../src/utils/crossTabSync';

const original: Note = { id: 'race-note', userId: 'guest', title: 'Title', contentMarkdown: 'Body', createdAt: 1000, updatedAt: 1000 };
let sequence = 0;
function remote(payload: unknown, timestamp = ++sequence) {
  window.dispatchEvent(new StorageEvent('storage', { key: 'pomofocus_cross_tab_event_v1', newValue: JSON.stringify({ type: 'NOTES_SYNC', tabId: 'fixture-tab', timestamp, payload }) }));
}
async function seed(note = original) {
  await db.notes.put(note);
  useNoteStore.setState({ notes: [note], activeNoteId: note.id, saveStatus: 'saved', dirtyFieldsByNoteId: {}, conflictsByNoteId: {}, baseUpdatedAtByNoteId: { [note.id]: note.updatedAt }, baseSnapshotsByNoteId: { [note.id]: { title: note.title, contentMarkdown: note.contentMarkdown } } });
}
beforeEach(async () => { useAuthStore.setState({ user: null }); await db.notes.clear(); await seed(); });
afterEach(async () => { useAuthStore.setState({ user: null }); vi.restoreAllMocks(); await useNoteStore.getState().deleteNote(original.id, true); });

describe('note save races', () => {
  it('does not write a clean stale note when switching notes', async () => {
    await db.notes.put({ ...original, contentMarkdown: 'Other tab body', updatedAt: 2000 });
    await useNoteStore.getState().saveNow(original.id);
    expect((await db.notes.get(original.id))?.contentMarkdown).toBe('Other tab body');
    expect(useNoteStore.getState().saveStatus).toBe('saved');
  });

  it('keeps typing done while a cloud save is in flight and saves it next', async () => {
    const note = { ...original, userId: 'fixture-user' };
    await seed(note);
    useAuthStore.setState({ user: { id: 'fixture-user' } as any });
    let complete!: (result: PatchCloudNoteResult) => void;
    const patch = vi.spyOn(NoteCloudService, 'patchNoteFields').mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    useNoteStore.getState().updateNoteBody(note.id, 'First draft');
    const saving = useNoteStore.getState().saveNow(note.id);
    await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    useNoteStore.getState().updateNoteBody(note.id, 'Second draft');
    complete({ status: 'patched', note: { ...note, contentMarkdown: 'First draft', updatedAt: 2000 } });
    await saving;
    expect(useNoteStore.getState().notes[0].contentMarkdown).toBe('Second draft');
    expect(useNoteStore.getState().dirtyFieldsByNoteId[note.id]?.contentMarkdown).toBe(true);
    patch.mockResolvedValue({ status: 'patched', note: { ...note, contentMarkdown: 'Second draft', updatedAt: 3000 } });
    await useNoteStore.getState().saveNow(note.id);
    expect((await db.notes.get(note.id))?.contentMarkdown).toBe('Second draft');
  });

  it('does not clear unrelated dirty fields when another field finishes saving', async () => {
    const get = vi.spyOn(db.notes, 'get');
    let resume!: (note: Note) => void;
    get.mockImplementationOnce(() => new Promise<Note>(resolve => { resume = resolve; }) as any);
    useNoteStore.getState().updateNoteTitle(original.id, 'Renamed');
    const saving = useNoteStore.getState().saveNow(original.id);
    useNoteStore.getState().updateNoteBody(original.id, 'Still typing');
    resume(original);
    await saving;
    expect(useNoteStore.getState().notes[0].contentMarkdown).toBe('Still typing');
    expect(useNoteStore.getState().dirtyFieldsByNoteId[original.id]?.contentMarkdown).toBe(true);
    await useNoteStore.getState().saveNow(original.id);
    expect((await db.notes.get(original.id))?.contentMarkdown).toBe('Still typing');
  });

  it('cancels a pending autosave after another tab deletes the note', async () => {
    useNoteStore.getState().updateNoteBody(original.id, 'Pending');
    remote({ action: 'delete', noteId: original.id, userId: 'guest' });
    expect(useNoteStore.getState().notes).toEqual([]);
    expect(useNoteStore.getState().dirtyFieldsByNoteId[original.id]).toBeUndefined();
    expect(useNoteStore.getState().baseSnapshotsByNoteId[original.id]).toBeUndefined();
  });

  it('retains the dirty patch and reports failure when cloud saving is offline', async () => {
    await seed({ ...original, userId: 'fixture-user' });
    useAuthStore.setState({ user: { id: 'fixture-user' } as any });
    const patch = vi.spyOn(NoteCloudService, 'patchNoteFields').mockResolvedValue({ status: 'offline' });
    useNoteStore.getState().updateNoteBody(original.id, 'Retry me');
    await useNoteStore.getState().saveNow(original.id);
    expect(useNoteStore.getState().saveStatus).toBe('error');
    expect(useNoteStore.getState().dirtyFieldsByNoteId[original.id]?.contentMarkdown).toBe(true);
    patch.mockResolvedValue({ status: 'patched', note: { ...original, userId: 'fixture-user', contentMarkdown: 'Retry me', updatedAt: Date.now() + 1 } });
    await useNoteStore.getState().saveNow(original.id);
    expect(useNoteStore.getState().saveStatus).toBe('saved');
    expect(useNoteStore.getState().dirtyFieldsByNoteId[original.id]).toBeUndefined();
  });

  it('merges a guest title edit with a body already saved by another tab', async () => {
    await db.notes.put({ ...original, contentMarkdown: 'Other tab body', updatedAt: 2000 });
    useNoteStore.getState().updateNoteTitle(original.id, 'Other title');
    await useNoteStore.getState().saveNow(original.id);
    expect(await db.notes.get(original.id)).toMatchObject({ title: 'Other title', contentMarkdown: 'Other tab body' });
  });

  it('keeps only the locally edited fields when resolving a conflict', async () => {
    useNoteStore.getState().updateNoteTitle(original.id, 'My title');
    const latest = { ...original, title: 'Their title', contentMarkdown: 'Their new body', updatedAt: 2000 };
    await db.notes.put(latest);
    await useNoteStore.getState().saveNow(original.id);
    expect(useNoteStore.getState().saveStatus).toBe('conflict');
    await useNoteStore.getState().resolveConflict(original.id, 'keep_local');
    expect(await db.notes.get(original.id)).toMatchObject({ title: 'My title', contentMarkdown: 'Their new body' });
  });

  it('serializes overlapping save requests and flushes the newer draft next', async () => {
    const note = { ...original, userId: 'fixture-user' };
    await seed(note);
    useAuthStore.setState({ user: { id: 'fixture-user' } as any });
    let complete!: (result: PatchCloudNoteResult) => void;
    const patch = vi.spyOn(NoteCloudService, 'patchNoteFields')
      .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockImplementationOnce(async (_id, _user, fields, _base, updatedAt) => ({ status: 'patched', note: { ...note, ...fields, updatedAt } }));
    useNoteStore.getState().updateNoteBody(note.id, 'First');
    const firstSave = useNoteStore.getState().saveNow(note.id);
    await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    useNoteStore.getState().updateNoteBody(note.id, 'Second');
    const secondSave = useNoteStore.getState().saveNow(note.id);
    expect(patch).toHaveBeenCalledTimes(1);
    complete({ status: 'patched', note: { ...note, contentMarkdown: 'First', updatedAt: Date.now() } });
    await Promise.all([firstSave, secondSave]);
    expect(patch).toHaveBeenCalledTimes(2);
    expect((await db.notes.get(note.id))?.contentMarkdown).toBe('Second');
    expect(useNoteStore.getState().saveStatus).toBe('saved');
  });

  it('does not resurrect a note deleted while its cloud response is pending', async () => {
    const note = { ...original, userId: 'fixture-user' };
    await seed(note);
    useAuthStore.setState({ user: { id: 'fixture-user' } as any });
    vi.spyOn(NoteCloudService, 'deleteNote').mockResolvedValue();
    let complete!: (result: PatchCloudNoteResult) => void;
    const patch = vi.spyOn(NoteCloudService, 'patchNoteFields').mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    useNoteStore.getState().updateNoteBody(note.id, 'Pending');
    const saving = useNoteStore.getState().saveNow(note.id);
    await vi.waitFor(() => expect(patch).toHaveBeenCalledOnce());
    await useNoteStore.getState().deleteNote(note.id);
    complete({ status: 'patched', note: { ...note, contentMarkdown: 'Pending', updatedAt: Date.now() } });
    await saving;
    expect(useNoteStore.getState().notes).toEqual([]);
    expect((await db.notes.get(note.id))?.deletedAt).toBeGreaterThan(0);
  });
});

it('delivers distinct edits with the same timestamp and long common prefix once each', () => {
  const received: unknown[] = [];
  const unsubscribe = subscribeCrossTabSync('NOTES_SYNC', payload => received.push(payload));
  const first = { action: 'patch', noteId: 'dedup-note', patch: { contentMarkdown: 'a'.repeat(100) + 'one' } };
  const second = { ...first, patch: { contentMarkdown: 'a'.repeat(100) + 'two' } };
  remote(first, 999999); remote(second, 999999); remote(first, 999999);
  unsubscribe();
  expect(received).toEqual([first, second]);
});
