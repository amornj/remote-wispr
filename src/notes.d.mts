export type SavedNote = {
  id: string;
  createdAt: string;
  text: string;
  kind: "transcript" | "translation";
  language: "th" | "en";
};
export const NOTES_KEY: string;
export function newestFirst(notes: SavedNote[]): SavedNote[];
export function loadNotes(store: Storage | undefined): SavedNote[];
export function saveNote(
  store: Storage | undefined,
  input: Pick<SavedNote, "text" | "kind" | "language">,
  options?: { now?: Date; id?: string },
): SavedNote;
export function deleteNotes(
  store: Storage | undefined,
  ids?: string[] | null,
): { notes: SavedNote[]; deleted: SavedNote[] };
export function restoreNotes(
  store: Storage | undefined,
  deleted: SavedNote[],
): SavedNote[];
export function notesText(notes: SavedNote[], ids?: string[] | null): string;
export function groupNotesByDate(
  notes: SavedNote[],
  timeZone?: string,
): { key: string; label: string; notes: SavedNote[] }[];
