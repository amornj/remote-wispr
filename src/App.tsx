import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Copy,
  LoaderCircle,
  Mic,
  NotebookText,
  Save,
  Settings2,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { captureAudio, type Microphone } from "./audio";
import ReviewNotes from "./ReviewNotes";
import { loadNotes, saveNote } from "./notes.mjs";
import { normalizePairingKey } from "./pairing-key.mjs";
import {
  loadConnection,
  saveConnection,
  forgetConnection,
  type SavedConnection,
} from "./connection.mjs";
import { prepareAutoCopy, type AutoCopy } from "./clipboard.mjs";
import { createHoldToTalk, type HoldToTalk } from "./shortcuts.mjs";
import {
  capturedResult,
  editResult,
  hasCurrentTranslation,
  resultText,
  type EditableResult,
} from "./result.mjs";

type Language = "th" | "en";
type Action = "transcribe" | "translate";
type Status =
  | "disconnected"
  | "connecting"
  | "ready"
  | "starting"
  | "recording"
  | "processing";
function storage(kind: "localStorage" | "sessionStorage") {
  try {
    return window[kind];
  } catch {
    return undefined;
  }
}
function readPreference(key: string, fallback: string) {
  try {
    return storage("localStorage")?.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
function endpointUrl(value: string) {
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (!local &&
      (!url.hostname.endsWith(".ts.net") ||
        !["https:", "wss:"].includes(url.protocol)))
  )
    throw new Error("Use your PC's Tailscale HTTPS address.");
  if (local && !["http:", "https:", "ws:", "wss:"].includes(url.protocol))
    throw new Error("Use an HTTP or WebSocket address.");
  url.protocol = ["https:", "wss:"].includes(url.protocol) ? "wss:" : "ws:";
  url.pathname = "/ws";
  return url.toString();
}
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function App() {
  const [initial] = useState(() =>
    loadConnection(
      storage("localStorage"),
      storage("sessionStorage"),
      import.meta.env.VITE_GATEWAY_URL || "",
    ),
  );
  const [endpoint, setEndpoint] = useState(initial.endpoint);
  const [token, setToken] = useState("");
  const [language, setLanguage] = useState<Language>(() =>
    readPreference("wispr.language", "th") === "en" ? "en" : "th",
  );
  const [action, setAction] = useState<Action>(() =>
    readPreference("wispr.action", "transcribe") === "translate"
      ? "translate"
      : "transcribe",
  );
  const [status, setStatus] = useState<Status>("disconnected");
  const [settings, setSettings] = useState(false);
  const [review, setReview] = useState(false);
  const [savedRecord, setSavedRecord] = useState<{
    id: string;
    fingerprint: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [partial, setPartial] = useState("");
  const [result, setResult] = useState<EditableResult | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [stage, setStage] = useState("");
  const [copyState, setCopyState] = useState<
    "idle" | "copying" | "copied" | "manual"
  >("idle");
  const [announcement, setAnnouncement] = useState("");
  const [remembered, setRemembered] = useState(!!initial.credential);
  const [translationReady, setTranslationReady] = useState(false);
  const saved = useRef<SavedConnection>(initial);
  const ws = useRef<WebSocket | null>(null);
  const microphone = useRef<Microphone | null>(null);
  const state = useRef<Status>("disconnected");
  const mounted = useRef(true);
  const currentRun = useRef(0);
  const lastLevel = useRef(0);
  const finishing = useRef(false);
  const started = useRef<{ resolve(): void; reject(e: Error): void } | null>(
    null,
  );
  const retry = useRef<number | undefined>(undefined);
  const retryCount = useRef(0);
  const autoCopy = useRef<AutoCopy | null>(null);
  const clipboardRevision = useRef(0);
  const translationCounter = useRef(0);
  const translationRequest = useRef<{
    id: number;
    text: string;
    language: Language;
  } | null>(null);
  const holdToTalk = useRef<HoldToTalk | null>(null);
  const stopOnStart = useRef(false);
  const actions = useRef({
    record: (_language?: Language) => Promise.resolve(),
    stop: () => Promise.resolve(),
    cancel: (_message?: string) => {},
  });
  const busy = ["starting", "recording", "processing"].includes(status);
  const connected = !["disconnected", "connecting"].includes(status);
  const output = result ? resultText(result, action) : partial;
  const noteKind =
    action === "translate" && hasCurrentTranslation(result)
      ? "translation"
      : "transcript";
  const noteFingerprint = result
    ? JSON.stringify([output, noteKind, result.language])
    : "";
  const recordSaved =
    !!savedRecord && savedRecord.fingerprint === noteFingerprint;

  function changeStatus(value: Status) {
    state.current = value;
    if (mounted.current) setStatus(value);
  }
  function showError(message: string) {
    setError(message);
    setAnnouncement(message);
  }
  function releaseMic() {
    microphone.current?.abort();
    microphone.current = null;
    holdToTalk.current?.reset();
    stopOnStart.current = false;
    setLevel(0);
  }
  function cancelCopy() {
    autoCopy.current?.cancel();
    autoCopy.current = null;
  }
  function disconnect() {
    window.clearTimeout(retry.current);
    currentRun.current++;
    releaseMic();
    cancelCopy();
    translationRequest.current = null;
    const socket = ws.current;
    ws.current = null;
    socket?.close();
    started.current?.reject(new Error("Connection closed."));
    started.current = null;
    changeStatus("disconnected");
  }
  function reconnectLater() {
    window.clearTimeout(retry.current);
    if (!mounted.current || !saved.current.credential || document.hidden)
      return;
    const delay = Math.min(15000, 1000 * 2 ** retryCount.current++);
    retry.current = window.setTimeout(() => {
      if (state.current === "disconnected")
        connect(saved.current.endpoint, saved.current.credential);
    }, delay);
  }
  function connect(
    address = endpoint,
    credential = token || saved.current.credential,
  ) {
    let url: string, key: string;
    try {
      key = normalizePairingKey(credential);
      url = endpointUrl(address);
    } catch (e) {
      showError(
        (e as Error).message ||
          "Enter your Tailscale address and gateway token.",
      );
      setSettings(true);
      return;
    }
    disconnect();
    setError("");
    changeStatus("connecting");
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      changeStatus("disconnected");
      showError("Cannot open the connection. Check the PC address.");
      reconnectLater();
      return;
    }
    ws.current = socket;
    let polling: number | undefined;
    const timeout = window.setTimeout(() => {
      if (ws.current === socket && state.current === "connecting") {
        showError("Cannot reach your PC. Check Tailscale and the gateway.");
        socket.close();
      }
    }, 12000);
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", key }));
    socket.onmessage = ({ data }) => {
      if (ws.current !== socket) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        showError("The gateway sent an invalid response.");
        socket.close();
        return;
      }
      if (message.type === "hello" || message.type === "status") {
        window.clearTimeout(timeout);
        if (message.type === "hello") {
          saved.current = {
            endpoint: address.trim(),
            credential:
              typeof message.sessionKey === "string" ? message.sessionKey : key,
          };
          const persisted = saveConnection(
            storage("localStorage"),
            storage("sessionStorage"),
            saved.current,
          );
          setRemembered(true);
          setToken("");
          retryCount.current = 0;
          if (!persisted)
            showError(
              "Browser storage is unavailable. Enable it to remember this device.",
            );
        }
        setTranslationReady(!!message.translationReady);
        if (message.ready) {
          window.clearInterval(polling);
          polling = undefined;
          if (state.current === "connecting") {
            changeStatus("ready");
            setStage("");
            setSettings(false);
            setAnnouncement("Connected. Ready to record.");
          }
        } else {
          setStage("Loading GPU models…");
          if (!polling)
            polling = window.setInterval(() => {
              if (socket.readyState === WebSocket.OPEN)
                socket.send(JSON.stringify({ type: "status" }));
            }, 2000);
        }
      } else if (message.type === "started") {
        started.current?.resolve();
        started.current = null;
      } else if (message.type === "partial") setPartial(message.text);
      else if (message.type === "processing") {
        changeStatus("processing");
        setStage(
          message.stage === "translating" ? "Translating…" : "Transcribing…",
        );
      } else if (
        message.type === "translated" ||
        message.type === "translation-error"
      ) {
        const request = translationRequest.current;
        if (!request || request.id !== message.id) return;
        translationRequest.current = null;
        changeStatus("ready");
        setStage("");
        if (
          message.type === "translated" &&
          typeof message.translation === "string"
        ) {
          setResult((previous) =>
            previous &&
            previous.text === request.text &&
            previous.language === request.language
              ? {
                  ...previous,
                  translation: message.translation,
                  translationSource: request.text,
                }
              : previous,
          );
          setAnnouncement(
            "Translation ready. Tap Copy to update the clipboard.",
          );
        } else {
          setAction("transcribe");
          showError(
            message.message || "Translation failed. Your transcript is kept.",
          );
        }
      } else if (message.type === "transcript")
        setResult({ text: message.text, language: message.language });
      else if (message.type === "result") {
        setResult(capturedResult(message));
        setPartial("");
        changeStatus("ready");
        setStage("");
        const text = message.translation || message.text;
        const prepared = autoCopy.current || prepareAutoCopy();
        autoCopy.current = prepared;
        const run = currentRun.current;
        const revision = clipboardRevision.current;
        if (text) {
          setCopyState("copying");
          void prepared.finish(text).then((copied) => {
            if (autoCopy.current === prepared) autoCopy.current = null;
            if (
              !mounted.current ||
              currentRun.current !== run ||
              clipboardRevision.current !== revision
            )
              return;
            setCopyState(copied ? "copied" : "manual");
            setAnnouncement(copied ? "Text copied." : "Text ready. Tap Copy.");
          });
        } else {
          prepared.cancel();
          setCopyState("idle");
          showError("No speech detected. Try again.");
        }
        if (message.translationError) showError(message.translationError);
      } else if (message.type === "cancelled") {
        cancelCopy();
        changeStatus("ready");
        setStage("");
      } else if (message.type === "error") {
        translationRequest.current = null;
        currentRun.current++;
        releaseMic();
        cancelCopy();
        started.current?.reject(new Error(message.message));
        started.current = null;
        showError(message.message);
        if (state.current !== "disconnected") changeStatus("ready");
      }
    };
    socket.onerror = () => {
      if (ws.current === socket)
        showError("Cannot reach your PC. Check Tailscale and the gateway.");
    };
    socket.onclose = ({ code }) => {
      window.clearTimeout(timeout);
      window.clearInterval(polling);
      if (ws.current !== socket) return;
      const previous = state.current;
      currentRun.current++;
      releaseMic();
      cancelCopy();
      translationRequest.current = null;
      started.current?.reject(new Error("Connection closed."));
      started.current = null;
      ws.current = null;
      changeStatus("disconnected");
      if (code === 4401) {
        forgetConnection(storage("localStorage"), storage("sessionStorage"));
        saved.current = { endpoint: address, credential: "" };
        setRemembered(false);
        setSettings(true);
        showError(
          "Gateway token rejected. Paste GATEWAY_TOKEN from .env.gateway once.",
        );
      } else {
        if (["recording", "processing", "starting"].includes(previous))
          showError("Connection interrupted. Please record again.");
        reconnectLater();
      }
    };
  }
  async function record(spokenLanguage: Language = language) {
    if (review) return;
    if (state.current !== "ready" || ws.current?.readyState !== WebSocket.OPEN)
      return;
    const run = ++currentRun.current,
      socket = ws.current;
    changeStatus("starting");
    setLanguage(spokenLanguage);
    setError("");
    setResult(null);
    setSavedRecord(null);
    setPartial("");
    setSeconds(0);
    clipboardRevision.current++;
    setCopyState("idle");
    cancelCopy();
    try {
      const mic = await captureAudio(
        (bytes) => {
          if (run !== currentRun.current || ws.current !== socket) return;
          if (
            socket.readyState !== WebSocket.OPEN ||
            socket.bufferedAmount > 320000
          ) {
            cancel("Connection too slow. Please record again.");
            return;
          }
          if (state.current === "recording") socket.send(bytes);
        },
        (value) => {
          if (performance.now() - lastLevel.current > 70) {
            setLevel(value);
            lastLevel.current = performance.now();
          }
        },
        () => cancel("Microphone interrupted. Please record again."),
      );
      if (run !== currentRun.current) {
        mic.abort();
        return;
      }
      microphone.current = mic;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          started.current = null;
          reject(
            new Error(
              "Your PC did not start recording. Reconnect and try again.",
            ),
          );
        }, 12000);
        started.current = {
          resolve: () => {
            window.clearTimeout(timer);
            resolve();
          },
          reject: (e) => {
            window.clearTimeout(timer);
            reject(e);
          },
        };
        socket.send(
          JSON.stringify({ type: "start", language: spokenLanguage, action }),
        );
      });
      if (run !== currentRun.current) return;
      changeStatus("recording");
      setAnnouncement("Recording started.");
      if (stopOnStart.current) {
        stopOnStart.current = false;
        void stop();
      }
    } catch (e) {
      if (run !== currentRun.current) return;
      releaseMic();
      cancelCopy();
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: "cancel" }));
      changeStatus(
        socket.readyState === WebSocket.OPEN ? "ready" : "disconnected",
      );
      showError(
        (e as Error).name === "NotAllowedError"
          ? "Allow microphone access in browser settings."
          : (e as Error).message,
      );
    }
  }
  async function stop() {
    if (state.current !== "recording" || finishing.current) return;
    finishing.current = true;
    // Start in the tap/key-up handler, before awaiting the worklet flush.
    if (!autoCopy.current) autoCopy.current = prepareAutoCopy();
    const mic = microphone.current;
    microphone.current = null;
    try {
      await mic?.stop();
    } catch (e) {
      finishing.current = false;
      cancel((e as Error).message);
      return;
    }
    finishing.current = false;
    if (state.current !== "recording") return;
    setLevel(0);
    changeStatus("processing");
    setStage("Transcribing…");
    ws.current?.send(JSON.stringify({ type: "finish" }));
  }
  function cancel(message = "") {
    if (state.current === "processing") {
      disconnect();
      connect(saved.current.endpoint, saved.current.credential);
      if (message) showError(message);
      return;
    }
    currentRun.current++;
    releaseMic();
    cancelCopy();
    started.current?.reject(new Error("Recording cancelled."));
    started.current = null;
    if (ws.current?.readyState === WebSocket.OPEN)
      ws.current.send(JSON.stringify({ type: "cancel" }));
    changeStatus(
      ws.current?.readyState === WebSocket.OPEN ? "ready" : "disconnected",
    );
    setPartial("");
    if (message) showError(message);
  }
  actions.current = { record, stop, cancel };
  useEffect(() => {
    mounted.current = true;
    if (saved.current.endpoint && saved.current.credential)
      connect(saved.current.endpoint, saved.current.credential);
    const resume = () => {
      if (
        !document.hidden &&
        saved.current.credential &&
        ["ready", "disconnected"].includes(state.current)
      )
        connect(saved.current.endpoint, saved.current.credential);
      if (document.hidden && ["starting", "recording"].includes(state.current))
        actions.current.cancel(
          "Recording stopped. Keep the app open while speaking.",
        );
    };
    const online = () => {
      if (state.current === "disconnected") resume();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", online);
    return () => {
      mounted.current = false;
      window.clearTimeout(retry.current);
      currentRun.current++;
      microphone.current?.abort();
      autoCopy.current?.cancel();
      const socket = ws.current;
      ws.current = null;
      socket?.close();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", online);
    };
    // The ref holds the latest authenticated credential.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      storage("localStorage")?.setItem("wispr.language", language);
      storage("localStorage")?.setItem("wispr.action", action);
    } catch {
      /* Preferences are optional. */
    }
  }, [language, action]);
  useEffect(() => {
    if (status !== "recording") return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 119) void actions.current.stop();
    }, 200);
    return () => window.clearInterval(timer);
  }, [status]);
  useEffect(() => {
    if (settings || review) return;
    const controller = createHoldToTalk({
      getStatus: () => state.current,
      start: (spoken) => {
        stopOnStart.current = false;
        void actions.current.record(spoken);
      },
      release: () => {
        if (state.current === "starting") {
          stopOnStart.current = true;
          autoCopy.current = prepareAutoCopy();
        } else if (state.current === "recording") void actions.current.stop();
      },
    });
    holdToTalk.current = controller;
    const blur = () => controller.up();
    window.addEventListener("keydown", controller.down);
    window.addEventListener("keyup", controller.up);
    window.addEventListener("blur", blur);
    return () => {
      controller.reset();
      window.removeEventListener("keydown", controller.down);
      window.removeEventListener("keyup", controller.up);
      window.removeEventListener("blur", blur);
    };
  }, [settings, review]);
  useEffect(() => {
    if (!settings) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    dialog?.querySelector<HTMLElement>("button,input")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettings(false);
      if (event.key !== "Tab" || !dialog) return;
      const items = [
        ...dialog.querySelectorAll<HTMLElement>("button:not(:disabled),input"),
      ];
      const first = items[0],
        last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [settings]);
  function saveRecord() {
    if (!result || busy || !output.trim() || recordSaved) return;
    try {
      const noteLanguage =
        noteKind === "translation"
          ? result.language === "th"
            ? "en"
            : "th"
          : result.language;
      const note = saveNote(storage("localStorage"), {
        text: output,
        language: noteLanguage,
        kind: noteKind,
      });
      setSavedRecord({ id: note.id, fingerprint: noteFingerprint });
      setAnnouncement("Record saved on this device.");
    } catch (e) {
      showError((e as Error).message);
    }
  }
  function closeReview() {
    setReview(false);
    if (savedRecord) {
      try {
        if (
          !loadNotes(storage("localStorage")).some(
            (note) => note.id === savedRecord.id,
          )
        )
          setSavedRecord(null);
      } catch {
        /* Saving will surface a storage error if needed. */
      }
    }
  }
  function cancelAutoCopyForReview() {
    clipboardRevision.current++;
    cancelCopy();
    setCopyState("manual");
  }
  function needsCopy() {
    clipboardRevision.current++;
    setCopyState("manual");
  }
  function chooseAction(next: Action) {
    if (busy) return;
    setAction(next);
    if (!result) return;
    if (next !== action) needsCopy();
    if (next !== "translate" || hasCurrentTranslation(result)) return;
    if (!result.text.trim() || result.text.length > 12000) {
      setAction("transcribe");
      showError("Enter a transcript of 1–12,000 characters to translate.");
      return;
    }
    if (
      state.current !== "ready" ||
      ws.current?.readyState !== WebSocket.OPEN ||
      !translationReady
    ) {
      setAction("transcribe");
      showError(
        "Connect your PC with its translation model ready, then tap Translation.",
      );
      return;
    }
    const request = {
      id: ++translationCounter.current,
      text: result.text,
      language: result.language,
    };
    translationRequest.current = request;
    setError("");
    changeStatus("processing");
    setStage("Translating…");
    ws.current.send(JSON.stringify({ type: "translate", ...request }));
  }
  async function copy() {
    if (!output) return;
    cancelCopy();
    const revision = ++clipboardRevision.current;
    try {
      await navigator.clipboard.writeText(output);
      if (clipboardRevision.current !== revision) return;
      setCopyState("copied");
      setAnnouncement("Text copied.");
    } catch {
      if (clipboardRevision.current !== revision) return;
      setCopyState("manual");
      showError("Select the text to copy it manually.");
    }
  }
  const statusText =
    status === "connecting"
      ? stage || "Connecting…"
      : connected
        ? "Connected"
        : "Connect PC";
  const micLabel =
    status === "recording"
      ? "Stop recording"
      : status === "starting"
        ? "Starting microphone"
        : status === "processing"
          ? "Processing"
          : connected
            ? "Start recording"
            : "Connect to record";
  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <AudioLines size={22} />
          <span>Remote Wispr</span>
        </div>
        <div className="header-actions">
          <button
            className="icon-button review-nav"
            aria-label="Review saved notes"
            title="Review"
            aria-pressed={review}
            disabled={busy}
            onClick={() => (review ? closeReview() : setReview(true))}
          >
            <NotebookText size={20} />
          </button>
          <button
            className="connection-button"
            onClick={() => {
              setError("");
              setSettings(true);
            }}
            disabled={busy}
            aria-label={`Connection settings: ${statusText}`}
          >
            <span className={`status-dot ${connected ? "online" : ""}`} />
            <span>{statusText}</span>
            <Settings2 size={17} />
          </button>
        </div>
      </header>
      {review ? (
        <ReviewNotes
          store={storage("localStorage")}
          onBack={closeReview}
          cancelAutoCopy={cancelAutoCopyForReview}
        />
      ) : (
        <>
          <section className="controls" aria-label="Recording options">
            <div
              className="segmented"
              role="group"
              aria-label="Spoken language"
            >
              <button
                aria-pressed={language === "th"}
                disabled={busy}
                onClick={() => setLanguage("th")}
              >
                <span lang="th">ก</span> Speak Thai
              </button>
              <button
                aria-pressed={language === "en"}
                disabled={busy}
                onClick={() => setLanguage("en")}
              >
                <span>Aa</span> Speak English
              </button>
            </div>
            <div className="segmented" role="group" aria-label="Output mode">
              <button
                aria-pressed={action === "transcribe"}
                disabled={busy}
                onClick={() => chooseAction("transcribe")}
              >
                Transcript
              </button>
              <button
                aria-pressed={action === "translate"}
                disabled={busy}
                onClick={() => chooseAction("translate")}
              >
                Translation{" "}
                <small>
                  {(result?.language || language) === "th" ? "→ EN" : "→ TH"}
                </small>
              </button>
            </div>
          </section>
          {error && !settings && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          <section className="result-panel" aria-label="Result">
            <div className="result-toolbar">
              <span className="result-label">
                {status === "recording"
                  ? "Listening…"
                  : result
                    ? action === "translate" && hasCurrentTranslation(result)
                      ? "Translation"
                      : "Transcript"
                    : "Text"}
              </span>
              <button
                className="save-record"
                onClick={saveRecord}
                disabled={!result || !output.trim() || busy || recordSaved}
                aria-label={recordSaved ? "Record saved" : "Save record"}
                title={
                  recordSaved
                    ? "Saved on this device"
                    : "Save record on this device"
                }
              >
                {recordSaved ? <Check size={16} /> : <Save size={16} />}
                <span>{recordSaved ? "Saved" : "Save"}</span>
              </button>
              <span
                className={`copy-status ${copyState === "manual" ? "needs-copy" : ""}`}
                role="status"
              >
                {copyState === "copied"
                  ? "Copied"
                  : copyState === "manual"
                    ? "Tap Copy"
                    : copyState === "copying"
                      ? "Copying…"
                      : "Auto-copy on"}
              </span>
              <button
                className="icon-button"
                onClick={() => void copy()}
                disabled={!output || busy}
                aria-label="Copy text"
              >
                {copyState === "copied" ? (
                  <Check size={18} />
                ) : (
                  <Copy size={18} />
                )}
              </button>
              <button
                className="icon-button"
                disabled={!output || busy}
                aria-label="Clear text"
                onClick={() => {
                  currentRun.current++;
                  clipboardRevision.current++;
                  cancelCopy();
                  setResult(null);
                  setSavedRecord(null);
                  setPartial("");
                  setCopyState("idle");
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <textarea
              className="result-text"
              aria-label="Recognized text"
              readOnly={!result || busy}
              value={output}
              maxLength={12000}
              onChange={(event) => {
                if (!result || busy) return;
                setResult(editResult(result, action, event.target.value));
                needsCopy();
              }}
              placeholder="Your text appears here…"
            />
          </section>
          <section
            className={`recorder ${status === "recording" ? "active" : ""}`}
            aria-label="Microphone"
          >
            <div className="recording-detail">
              {status === "recording" ? (
                <>
                  <span className="record-dot" />
                  {clock(seconds)}
                  <span className="level-meter">
                    <i
                      style={{
                        width: `${Math.max(5, Math.min(100, level * 250))}%`,
                      }}
                    />
                  </span>
                </>
              ) : status === "processing" ? (
                stage
              ) : status === "starting" ? (
                "Starting…"
              ) : (
                ""
              )}
            </div>
            <button
              className="mic-button"
              aria-label={micLabel}
              aria-pressed={status === "recording"}
              disabled={
                status === "starting" ||
                status === "processing" ||
                status === "connecting" ||
                (action === "translate" && connected && !translationReady)
              }
              onClick={() => {
                if (status === "recording") void stop();
                else if (status === "ready") void record();
                else if (saved.current.credential)
                  connect(saved.current.endpoint, saved.current.credential);
                else setSettings(true);
              }}
            >
              {status === "recording" ? (
                <Square size={28} fill="currentColor" />
              ) : status === "starting" ||
                status === "processing" ||
                status === "connecting" ? (
                <LoaderCircle className="spin" size={31} />
              ) : (
                <Mic size={31} />
              )}
            </button>
            <div className="recording-detail right">
              {busy && (
                <button className="cancel-button" onClick={() => cancel()}>
                  Cancel
                </button>
              )}
            </div>
            <p className="desktop-shortcuts">
              Hold <kbd>Right Alt</kbd> Thai <span>·</span>{" "}
              <kbd>Right Ctrl</kbd> English
            </p>
          </section>
        </>
      )}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      {settings && (
        <div
          className="modal-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSettings(false);
          }}
        >
          <section
            className="connection-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="connection-title"
          >
            <div className="dialog-heading">
              <h1 id="connection-title">Connect your PC</h1>
              <button
                className="icon-button"
                aria-label="Close settings"
                onClick={() => setSettings(false)}
              >
                <X size={21} />
              </button>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                connect();
              }}
            >
              <label htmlFor="gateway">Tailscale address</label>
              <input
                id="gateway"
                type="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                required
                placeholder="https://your-pc.your-tailnet.ts.net"
              />
              <label htmlFor="token">Gateway token</label>
              <input
                id="token"
                type="password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={
                  remembered
                    ? "Saved on this device"
                    : "Paste GATEWAY_TOKEN once"
                }
                required={!remembered}
                onPaste={(event) => {
                  const text =
                    event.clipboardData.getData("text/plain") ||
                    event.clipboardData.getData("text");
                  if (!text) return;
                  try {
                    const normalized = normalizePairingKey(text);
                    event.preventDefault();
                    setToken(normalized);
                  } catch {
                    /* Validate native paste on submit. */
                  }
                }}
              />
              <p className="input-help">
                Saved on this device. Reconnects when you reopen the app.
              </p>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="primary-button"
                disabled={status === "connecting"}
                type="submit"
              >
                {status === "connecting" ? "Connecting…" : "Save & connect"}
              </button>
              {remembered && (
                <button
                  className="forget-button"
                  type="button"
                  onClick={() => {
                    disconnect();
                    forgetConnection(
                      storage("localStorage"),
                      storage("sessionStorage"),
                    );
                    saved.current = { endpoint, credential: "" };
                    setRemembered(false);
                    setToken("");
                    setError("");
                  }}
                >
                  Forget this device
                </button>
              )}
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
