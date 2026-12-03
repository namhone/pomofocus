export interface Note {
  id: string;               // UUID v4
  userId?: string;          // V8.1 Local-First user ownership
  title: string;
  contentMarkdown: string;
  linkedTaskId?: string | null;    // Khóa ngoại lỏng lẻo tới Task
  linkedProjectId?: string | null; // Khóa ngoại lỏng lẻo tới Project
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;       // V8.1 Soft delete tombstone
  synced?: boolean;                // V8.1 cloud sync status
}

export interface NotePatch {
  title?: string;
  contentMarkdown?: string;
  linkedTaskId?: string | null;
  linkedProjectId?: string | null;
  deletedAt?: number | null;
}

export interface NoteDirtyFields {
  title?: boolean;
  contentMarkdown?: boolean;
}

export interface NoteConflict {
  noteId: string;
  localNote: Note;
  remoteNote: Note;
  conflictingFields: ('title' | 'contentMarkdown')[];
  detectedAt: number;
}

export type NoteSaveStatus = 'saved' | 'saving' | 'error' | 'conflict';
