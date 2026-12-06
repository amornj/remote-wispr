import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  NotebookText,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  deleteNotes,
  groupNotesByDate,
  loadNotes,
  NOTES_KEY,
  notesText,
  restoreNotes,
  type SavedNote,
} from "./notes.mjs";

type Props = {
  store: Storage | undefined;
  onBack(): void;
  cancelAutoCopy(): void;
};

export default function ReviewNotes({ store, onBack, cancelAutoCopy }: Props) {
  const [notes, setNotes] = useState<SavedNote[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleted, setDeleted] = useState<SavedNote[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const allCheckbox = useRef<HTMLInputElement>(null);
  const copyRevision = useRef(0);
  const selectedCount = notes.filter((note) => selected.has(note.id)).length;
  const allSelected = notes.length > 0 && selectedCount === notes.length;
  const groups = useMemo(() => groupNotesByDate(notes), [notes]);
  const timeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      }),
    [],
  );
  useEffect(() => {
    const refresh = () => {
      try {
        const current = loadNotes(store);
        setNotes(current);
        setSelected(
          (previous) =>
            new Set(
              [...previous].filter((id) =>
                current.some((note) => note.id === id),
              ),
            ),
        );
        setError("");
      } catch (e) {
        setError((e as Error).message);
      }
    };
    refresh();
    const changed = (event: StorageEvent) => {
      if (event.key === NOTES_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", changed);
    return () => {
      copyRevision.current++;
      window.removeEventListener("storage", changed);
    };
  }, [store]);
  useEffect(() => {
    if (allCheckbox.current)
      allCheckbox.current.indeterminate = selectedCount > 0 && !allSelected;
  }, [selectedCount, allSelected]);
  function toggle(id: string) {
    copyRevision.current++;
    setNotice("");
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function copy(all: boolean) {
    const text = notesText(notes, all ? null : [...selected]);
    if (!text) return;
    const revision = ++copyRevision.current;
    cancelAutoCopy();
    try {
      await navigator.clipboard.writeText(text);
      if (revision === copyRevision.current) {
        setNotice(
          `Copied ${all ? notes.length : selectedCount} ${(all && notes.length === 1) || (!all && selectedCount === 1) ? "note" : "notes"}.`,
        );
        setError("");
      }
    } catch {
      if (revision === copyRevision.current)
        setError("Clipboard access was blocked. Please try Copy again.");
    }
  }
  function remove(all: boolean) {
    try {
      const outcome = deleteNotes(store, all ? null : [...selected]);
      copyRevision.current++;
      setNotes(outcome.notes);
      setDeleted(outcome.deleted);
      setSelected(new Set());
      setNotice("");
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function undo() {
    try {
      setNotes(restoreNotes(store, deleted));
      setDeleted([]);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="review-shell" aria-label="Saved notes">
      <div className="review-heading">
        <button
          className="icon-button"
          onClick={onBack}
          aria-label="Back to recording"
        >
          <ArrowLeft size={21} />
        </button>
        <div>
          <h1>Review</h1>
          <p>
            {notes.length} {notes.length === 1 ? "note" : "notes"} · On this
            device
          </p>
        </div>
      </div>
      <div className="review-selection">
        <label>
          <input
            ref={allCheckbox}
            type="checkbox"
            checked={allSelected}
            disabled={!notes.length}
            onChange={() => {
              copyRevision.current++;
              setNotice("");
              setSelected(
                allSelected ? new Set() : new Set(notes.map((note) => note.id)),
              );
            }}
          />
          Select all
        </label>
        <span>{selectedCount} selected</span>
      </div>
      <div className="review-actions">
        <button disabled={!selectedCount} onClick={() => void copy(false)}>
          <Copy size={16} />
          Copy selected
        </button>
        <button disabled={!notes.length} onClick={() => void copy(true)}>
          <Copy size={16} />
          Copy all
        </button>
        <button
          className="delete-action"
          disabled={!selectedCount}
          onClick={() => remove(false)}
        >
          <Trash2 size={16} />
          Delete selected
        </button>
        <button
          className="delete-action"
          disabled={!notes.length}
          onClick={() => remove(true)}
        >
          <Trash2 size={16} />
          Delete all
        </button>
      </div>
      {error && (
        <p className="review-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="review-notice" role="status">
          <Check size={15} />
          {notice}
        </p>
      )}
      {deleted.length > 0 && (
        <div className="undo-banner" role="status">
          <span>
            {deleted.length} {deleted.length === 1 ? "note" : "notes"} deleted
          </span>
          <button onClick={undo}>
            <Undo2 size={15} />
            Undo
          </button>
        </div>
      )}
      <div className="notes-list">
        {!notes.length && !error && (
          <div className="notes-empty">
            <NotebookText size={30} />
            <p>No saved notes yet.</p>
          </div>
        )}
        {groups.map((group) => (
          <section
            className="note-group"
            key={group.key}
            aria-label={group.label}
          >
            <h2>{group.label}</h2>
            {group.notes.map((note) => (
              <label
                className={`note-card ${selected.has(note.id) ? "selected" : ""}`}
                key={note.id}
              >
                <input
                  type="checkbox"
                  checked={selected.has(note.id)}
                  onChange={() => toggle(note.id)}
                  aria-label={`Select note: ${note.text.slice(0, 60)}`}
                />
                <span className="note-body">
                  <span className="note-meta">
                    <time dateTime={note.createdAt}>
                      {timeFormatter.format(new Date(note.createdAt))}
                    </time>
                    <span>
                      {note.kind === "translation"
                        ? "Translation"
                        : "Transcript"}{" "}
                      · {note.language === "th" ? "Thai" : "English"}
                    </span>
                  </span>
                  <span className="note-text">{note.text}</span>
                </span>
              </label>
            ))}
          </section>
        ))}
      </div>
    </section>
  );
}
