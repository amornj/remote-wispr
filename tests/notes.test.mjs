import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deleteNotes,
  groupNotesByDate,
  loadNotes,
  NOTES_KEY,
  notesText,
  restoreNotes,
  saveNote,
} from "../src/notes.mjs";

function storage(initial = []) {
  const data = new Map(initial);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}
function add(store, id, date, text, kind = "transcript") {
  return saveNote(
    store,
    { text, kind, language: "th" },
    { id, now: new Date(date) },
  );
}

test("saved displayed text and edits survive reopening, sorted latest first", () => {
  const store = storage();
  add(store, "old", "2026-12-05T10:00:00Z", "ข้อความเก่า");
  add(
    store,
    "new",
    "2026-12-06T10:00:00Z",
    "แก้ไขแล้ว\nบรรทัดที่สอง",
    "translation",
  );
  const reopened = storage([...store.data]);
  const notes = loadNotes(reopened);
  assert.deepEqual(
    notes.map((note) => note.id),
    ["new", "old"],
  );
  assert.equal(notes[0].text, "แก้ไขแล้ว\nบรรทัดที่สอง");
  assert.equal(notes[0].kind, "translation");
});

test("date groups follow the device timezone across midnight", () => {
  const store = storage();
  add(store, "before", "2026-12-05T16:59:59Z", "Before midnight");
  add(store, "after", "2026-12-05T17:00:00Z", "After midnight");
  add(store, "later", "2026-12-05T18:00:00Z", "Later");
  const groups = groupNotesByDate(loadNotes(store), "Asia/Bangkok");
  assert.deepEqual(
    groups.map((group) => group.key),
    ["2026-12-06", "2026-12-05"],
  );
  assert.deepEqual(
    groups[0].notes.map((note) => note.id),
    ["later", "after"],
  );
});

test("copy selected and copy all use oldest-first order while Review stays newest first", () => {
  const store = storage();
  add(store, "first", "2026-12-04T10:00:00Z", "First");
  add(store, "second", "2026-12-05T10:00:00Z", "Second");
  add(store, "third", "2026-12-06T10:00:00Z", "Third");
  const notes = loadNotes(store);
  assert.equal(notesText(notes), "First\n\nSecond\n\nThird");
  assert.equal(notesText(notes, ["third", "first"]), "First\n\nThird");
  assert.equal(notesText(notes, []), "");
  assert.deepEqual(loadNotes(store), notes);
  assert.deepEqual(notes.map((note) => note.id), ["third", "second", "first"]);
});

test("delete selected, delete all, and Undo preserve other notes", () => {
  const store = storage();
  add(store, "one", "2026-12-04T10:00:00Z", "One");
  add(store, "two", "2026-12-05T10:00:00Z", "Two");
  const removed = deleteNotes(store, ["one"]);
  assert.deepEqual(
    removed.notes.map((note) => note.id),
    ["two"],
  );
  add(store, "three", "2026-12-06T10:00:00Z", "Three");
  assert.deepEqual(
    restoreNotes(store, removed.deleted).map((note) => note.id),
    ["three", "two", "one"],
  );
  assert.equal(restoreNotes(store, removed.deleted).length, 3);
  const all = deleteNotes(store);
  assert.equal(loadNotes(store).length, 0);
  assert.equal(restoreNotes(store, all.deleted).length, 3);
});

test("blocked or full storage never silently loses existing notes", () => {
  const store = storage();
  add(store, "kept", "2026-12-06T10:00:00Z", "Keep this");
  const original = store.getItem(NOTES_KEY);
  store.setItem = () => {
    throw new Error("Quota exceeded");
  };
  assert.throws(
    () => add(store, "new", "2026-12-06T11:00:00Z", "New"),
    /storage may be full/,
  );
  assert.throws(() => deleteNotes(store), /storage may be full/);
  assert.equal(store.getItem(NOTES_KEY), original);
  assert.throws(() => loadNotes(undefined), /storage is unavailable/);
});

test("corrupt storage and empty notes are rejected without overwriting stored data", () => {
  const store = storage([[NOTES_KEY, "{invalid-json"]]);
  assert.throws(
    () => add(store, "new", "2026-12-06T10:00:00Z", "Text"),
    /could not be read/,
  );
  assert.equal(store.getItem(NOTES_KEY), "{invalid-json");
  assert.throws(
    () => add(storage(), "empty", "2026-12-06T10:00:00Z", "   "),
    /enter some text/,
  );
});
