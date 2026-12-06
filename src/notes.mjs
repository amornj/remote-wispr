export const NOTES_KEY = "wispr.notes.v1";

export function newestFirst(notes) {
  return [...notes].sort(
    (a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      b.id.localeCompare(a.id),
  );
}

export function loadNotes(store) {
  if (!store)
    throw new Error(
      "Browser storage is unavailable. Enable it to save notes on this device.",
    );
  const raw = store.getItem(NOTES_KEY);
  if (!raw) return [];
  let notes;
  try {
    notes = JSON.parse(raw);
  } catch {
    throw new Error(
      "Saved notes could not be read. Your stored data has been kept.",
    );
  }
  if (
    !Array.isArray(notes) ||
    notes.some(
      (note) =>
        !note ||
        typeof note.id !== "string" ||
        typeof note.text !== "string" ||
        typeof note.createdAt !== "string" ||
        !Number.isFinite(Date.parse(note.createdAt)) ||
        !["th", "en"].includes(note.language) ||
        !["transcript", "translation"].includes(note.kind),
    )
  )
    throw new Error(
      "Saved notes could not be read. Your stored data has been kept.",
    );
  return newestFirst(notes);
}

function persist(store, notes) {
  try {
    store.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    throw new Error(
      "Could not save notes. Device storage may be full or blocked. Your existing notes are kept.",
    );
  }
  return notes;
}

export function saveNote(
  store,
  { text, kind, language },
  { now = new Date(), id = globalThis.crypto.randomUUID() } = {},
) {
  if (
    typeof text !== "string" ||
    !text.trim() ||
    !["transcript", "translation"].includes(kind) ||
    !["th", "en"].includes(language)
  )
    throw new Error("Finish a recording or enter some text before saving.");
  const notes = loadNotes(store);
  const note = { id, createdAt: now.toISOString(), text, kind, language };
  persist(store, newestFirst([...notes, note]));
  return note;
}

export function deleteNotes(store, ids) {
  const notes = loadNotes(store),
    selected = ids == null ? null : new Set(ids);
  const deleted = notes.filter(
    (note) => selected == null || selected.has(note.id),
  );
  const remaining = notes.filter(
    (note) => selected != null && !selected.has(note.id),
  );
  persist(store, remaining);
  return { notes: remaining, deleted };
}

export function restoreNotes(store, deleted) {
  const notes = loadNotes(store),
    existing = new Set(notes.map((note) => note.id));
  return persist(
    store,
    newestFirst([
      ...notes,
      ...deleted.filter((note) => !existing.has(note.id)),
    ]),
  );
}

export function notesText(notes, ids) {
  const selected = ids == null ? null : new Set(ids);
  return newestFirst(notes)
    .reverse()
    .filter((note) => selected == null || selected.has(note.id))
    .map((note) => note.text)
    .join("\n\n");
}

export function groupNotesByDate(
  notes,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  const dateKey = new Intl.DateTimeFormat("en-CA-u-ca-gregory", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const label = new Intl.DateTimeFormat(undefined, {
    timeZone,
    dateStyle: "full",
  });
  const groups = new Map();
  for (const note of newestFirst(notes)) {
    const date = new Date(note.createdAt),
      key = dateKey.format(date);
    if (!groups.has(key))
      groups.set(key, { key, label: label.format(date), notes: [] });
    groups.get(key).notes.push(note);
  }
  return [...groups.values()];
}
