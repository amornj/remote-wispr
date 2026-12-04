import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Mic,
  Square,
  Copy,
  Check,
  Download,
  Settings2,
  Monitor,
  ShieldCheck,
  Radio,
  X,
  ChevronDown,
  Languages,
  FileText,
  Headphones,
  ExternalLink,
  RotateCcw,
  LoaderCircle,
  CircleHelp,
  Power,
  PlugZap,
} from "lucide-react";
import { captureAudio, type Microphone } from "./audio";
import { normalizePairingKey } from "./pairing-key.mjs";

type Language = "th" | "en";
type Action = "transcribe" | "translate";
type Status =
  | "disconnected"
  | "connecting"
  | "ready"
  | "starting"
  | "recording"
  | "processing";
type Result = {
  text: string;
  translation?: string;
  language: Language;
  translationError?: string;
};
const names = { th: "Thai", en: "English" };
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;

function readStorage(store: Storage, key: string) {
  try {
    return store.getItem(key) || "";
  } catch {
    return "";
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
    throw new Error(
      "Use your Tailscale HTTPS address, such as https://your-pc.your-tailnet.ts.net.",
    );
  if (local && !["http:", "https:", "ws:", "wss:"].includes(url.protocol))
    throw new Error("Use an HTTP or WebSocket address.");
  url.protocol = ["https:", "wss:"].includes(url.protocol) ? "wss:" : "ws:";
  url.pathname = "/ws";
  return url.toString();
}

export default function App() {
  const [language, setLanguage] = useState<Language>("th");
  const [action, setAction] = useState<Action>("transcribe");
  const [status, setStatus] = useState<Status>("disconnected");
  const [endpoint, setEndpoint] = useState(
    () =>
      readStorage(localStorage, "wispr.endpoint") ||
      import.meta.env.VITE_GATEWAY_URL ||
      "",
  );
  const [key, setKey] = useState(() =>
    readStorage(sessionStorage, "wispr.key"),
  );
  const [settings, setSettings] = useState(false);
  const [guide, setGuide] = useState(false);
  const [error, setError] = useState("");
  const [gpu, setGpu] = useState("");
  const [translationReady, setTranslationReady] = useState(false);
  const [partial, setPartial] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [resultTab, setResultTab] = useState<"output" | "original">("output");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [stage, setStage] = useState("");
  const [copied, setCopied] = useState(false);
  const [sessions, setSessions] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const ws = useRef<WebSocket | null>(null);
  const microphone = useRef<Microphone | null>(null);
  const state = useRef<Status>("disconnected");
  const started = useRef<{
    resolve: () => void;
    reject: (e: Error) => void;
  } | null>(null);
  const mounted = useRef(true);
  const currentRun = useRef(0);
  const lastLevel = useRef(0);
  const finishing = useRef(false);
  const busy = ["starting", "recording", "processing"].includes(status);
  const connected = !["disconnected", "connecting"].includes(status);
  const output = result
    ? resultTab === "original"
      ? result.text
      : result.translation || result.text
    : partial;

  const changeStatus = (value: Status) => {
    state.current = value;
    if (mounted.current) setStatus(value);
  };
  const releaseMic = () => {
    microphone.current?.abort();
    microphone.current = null;
    setLevel(0);
  };
  const showError = (message: string) => {
    setError(message);
    setAnnouncement(message);
  };
  const disconnect = () => {
    currentRun.current++;
    releaseMic();
    ws.current?.close();
    ws.current = null;
    started.current?.reject(new Error("Connection closed."));
    started.current = null;
    changeStatus("disconnected");
  };
  function connect(address = endpoint, pairingKey = key) {
    let url: string;
    let normalizedKey: string;
    try {
      normalizedKey = normalizePairingKey(pairingKey);
      url = endpointUrl(address);
    } catch (e) {
      showError((e as Error).message || "Enter a valid Tailscale address.");
      return;
    }
    disconnect();
    setError("");
    changeStatus("connecting");
    try {
      localStorage.setItem("wispr.endpoint", address.trim());
    } catch {
      /* Storage may be disabled. */
    }
    const socket = new WebSocket(url);
    let acceptedKey = normalizedKey;
    ws.current = socket;
    const timeout = window.setTimeout(() => {
      if (ws.current === socket && state.current === "connecting") {
        showError(
          "Cannot reach your PC. Turn on Tailscale on both devices and check the gateway.",
        );
        socket.close();
      }
    }, 12000);
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: "auth", key: normalizedKey }));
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
        if (message.type === "hello") {
          if (typeof message.sessionKey === "string")
            acceptedKey = message.sessionKey;
          setKey(acceptedKey);
          try {
            sessionStorage.setItem("wispr.key", acceptedKey);
          } catch {
            /* Pairing also works when session storage is disabled. */
          }
        }
        window.clearTimeout(timeout);
        setGpu(message.gpu || "");
        setTranslationReady(!!message.translationReady);
        if (message.ready) {
          if (state.current === "connecting") {
            changeStatus("ready");
            setSettings(false);
            setError("");
            setAnnouncement("Your PC is connected. Ready to record.");
          }
        } else {
          showError(
            "Your GPU models are still loading. Reconnect when the gateway says Ready.",
          );
          socket.close();
        }
      } else if (message.type === "started") {
        started.current?.resolve();
        started.current = null;
      } else if (message.type === "partial") setPartial(message.text);
      else if (message.type === "processing") {
        changeStatus("processing");
        setStage(message.stage);
      } else if (message.type === "transcript")
        setResult({ text: message.text, language: message.language });
      else if (message.type === "result") {
        setResult(message);
        setPartial("");
        setResultTab("output");
        changeStatus("ready");
        setStage("");
        if (message.text) setSessions((value) => value + 1);
        if (message.translationError) showError(message.translationError);
        else if (!message.text)
          showError(
            "No speech detected. Move closer to the microphone and try again.",
          );
        else
          setAnnouncement(
            message.translation
              ? "Translation is ready."
              : "Transcript is ready.",
          );
      } else if (message.type === "cancelled") {
        changeStatus("ready");
        setStage("");
      } else if (message.type === "error") {
        currentRun.current++;
        releaseMic();
        started.current?.reject(new Error(message.message));
        started.current = null;
        showError(message.message);
        if (state.current !== "disconnected") changeStatus("ready");
      }
    };
    socket.onerror = () => {
      if (ws.current === socket)
        showError(
          "Cannot reach your PC. Check Tailscale, your address, and browser network permissions.",
        );
    };
    socket.onclose = ({ code, reason }) => {
      window.clearTimeout(timeout);
      if (ws.current !== socket) return;
      currentRun.current++;
      releaseMic();
      started.current?.reject(new Error("Connection closed."));
      started.current = null;
      ws.current = null;
      const previous = state.current;
      changeStatus("disconnected");
      if (code === 4401) {
        try {
          sessionStorage.removeItem("wispr.key");
        } catch {
          /* Storage may be disabled. */
        }
        showError(
          reason === "Pairing code rejected"
            ? "That pairing code is invalid, expired, or already used. Generate a new code on your PC and enter its 6 digits."
            : "Pairing key rejected. Use a fresh 6-digit pairing code from your PC, or copy the gateway key from .env.gateway.",
        );
      } else if (["recording", "processing", "starting"].includes(previous))
        showError(
          "Connection interrupted. Your recording stopped. Reconnect and record again.",
        );
    };
  }
  async function record() {
    if (state.current !== "ready" || ws.current?.readyState !== WebSocket.OPEN)
      return;
    const run = ++currentRun.current;
    const socket = ws.current;
    changeStatus("starting");
    setError("");
    setResult(null);
    setPartial("");
    setSeconds(0);
    setResultTab("output");
    try {
      const mic = await captureAudio(
        (bytes) => {
          if (run !== currentRun.current || ws.current !== socket) return;
          if (
            socket.readyState !== WebSocket.OPEN ||
            socket.bufferedAmount > 320000
          ) {
            cancel("The connection is too slow. Please record again.");
            return;
          }
          // Audio starts only after the server accepts this recording.
          if (state.current === "recording") socket.send(bytes);
        },
        (value) => {
          if (performance.now() - lastLevel.current > 70) {
            setLevel(value);
            lastLevel.current = performance.now();
          }
        },
        () => cancel("Your microphone was interrupted. Please record again."),
      );
      if (run !== currentRun.current) {
        mic.abort();
        return;
      }
      microphone.current = mic;
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          started.current = null;
          reject(
            new Error(
              "Your PC did not start recording. Reconnect and try again.",
            ),
          );
        }, 12000);
        started.current = {
          resolve: () => {
            window.clearTimeout(timeout);
            resolve();
          },
          reject: (e) => {
            window.clearTimeout(timeout);
            reject(e);
          },
        };
        socket.send(JSON.stringify({ type: "start", language, action }));
      });
      if (run !== currentRun.current) return;
      changeStatus("recording");
      setAnnouncement("Recording started.");
    } catch (e) {
      if (run !== currentRun.current) return;
      releaseMic();
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: "cancel" }));
      changeStatus(
        socket.readyState === WebSocket.OPEN ? "ready" : "disconnected",
      );
      const message =
        (e as Error).name === "NotAllowedError"
          ? "Microphone permission was denied. Allow microphone access in your browser settings."
          : (e as Error).message;
      showError(message);
    }
  }
  async function stop() {
    if (state.current !== "recording" || finishing.current) return;
    finishing.current = true;
    // Keep recording state until the worklet flushes its last audio message.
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
    setStage("transcribing");
    ws.current?.send(JSON.stringify({ type: "finish" }));
  }
  function cancel(message = "") {
    if (state.current === "processing") {
      disconnect();
      connect();
      if (message) showError(message);
      return;
    }
    currentRun.current++;
    releaseMic();
    started.current?.reject(new Error("Recording cancelled."));
    started.current = null;
    if (ws.current?.readyState === WebSocket.OPEN)
      ws.current.send(JSON.stringify({ type: "cancel" }));
    changeStatus(
      ws.current?.readyState === WebSocket.OPEN ? "ready" : "disconnected",
    );
    if (message) showError(message);
    setPartial("");
  }
  useEffect(() => {
    mounted.current = true;
    if (endpoint && key) connect();
    return () => {
      mounted.current = false;
      currentRun.current++;
      microphone.current?.abort();
      ws.current?.close();
      ws.current = null;
    };
    // Only reconnect automatically on mount; editing settings is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (status !== "recording") return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 119) void stop();
    }, 200);
    return () => window.clearInterval(timer);
  }, [status]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && ["starting", "recording"].includes(state.current))
        cancel(
          "Recording stopped because the app went into the background. Keep this page open while speaking.",
        );
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, []);
  useEffect(() => {
    if (!settings && !guide) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const first = dialog?.querySelector<HTMLElement>("button,input");
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettings(false);
        setGuide(false);
      }
      if (event.key === "Tab" && dialog) {
        const items = [
          ...dialog.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input,a[href]",
          ),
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
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [settings, guide]);
  async function copy() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setAnnouncement("Text copied.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showError("Clipboard unavailable. Select the text and copy it manually.");
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([output], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `wispr-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }
  const statusLabel =
    status === "connecting"
      ? "Connecting…"
      : connected
        ? "PC connected"
        : "Connect your PC";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Remote Wispr home">
          <span className="brand-mark">
            <AudioLines size={23} />
          </span>
          <span>
            remote<span className="brand-light">wispr</span>
            <small>YOUR VOICE. YOUR SPACE.</small>
          </span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          <button
            className="nav-item active"
            onClick={() => {
              setSettings(false);
              setGuide(false);
            }}
          >
            <AudioLines size={19} /> Dictation{" "}
            <span className="nav-pill">LIVE</span>
          </button>
          <button
            className="nav-item"
            onClick={() => setSettings(true)}
            disabled={busy}
          >
            <PlugZap size={19} /> Connection
          </button>
        </nav>
        <div className="sidebar-note">
          <span className="small-orbit">
            <ShieldCheck size={20} />
          </span>
          <h3>A little more private.</h3>
          <p>
            Your voice is processed on your own PC. Your thoughts stay yours.
          </p>
          <span className="privacy-tag">
            <span /> Local GPU inference
          </span>
        </div>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setGuide(true)}>
            <CircleHelp size={18} /> Getting started <ExternalLink size={13} />
          </button>
          <div className="personal">
            <span className="avatar">Y</span>
            <div>
              Your workspace<small>Personal · No cloud AI</small>
            </div>
            <ShieldCheck size={16} />
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span>
            <strong>Dictation</strong>
          </div>
          <button
            className={`connection-button ${connected ? "online" : ""}`}
            onClick={() => setSettings(true)}
            disabled={busy}
          >
            <span className="status-dot" />
            {statusLabel}
            <ChevronDown size={14} />
          </button>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span /> LESS TYPING, MORE THINKING
              </div>
              <h1>
                Your voice, <em>in writing.</em>
              </h1>
              <p>Speak your mind. We’ll find the words.</p>
            </div>
            <div className="heading-icon" aria-hidden="true">
              <AudioLines size={36} />
            </div>
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button aria-label="Dismiss message" onClick={() => setError("")}>
                <X size={17} />
              </button>
            </div>
          )}
          <div className="studio-grid">
            <section className="record-card" aria-labelledby="record-heading">
              <div className="card-heading">
                <span className="section-icon">
                  <Mic size={17} />
                </span>
                <h2 id="record-heading">Start with a thought</h2>
                <span className="step-tag">01</span>
              </div>
              <fieldset disabled={busy}>
                <legend>I'm speaking in</legend>
                <div className="segmented language">
                  <button
                    type="button"
                    className={language === "th" ? "selected" : ""}
                    onClick={() => setLanguage("th")}
                    aria-pressed={language === "th"}
                  >
                    <span className="language-glyph">ก</span>
                    <span>
                      Thai <small>ภาษาไทย</small>
                    </span>
                    {language === "th" && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    className={language === "en" ? "selected" : ""}
                    onClick={() => setLanguage("en")}
                    aria-pressed={language === "en"}
                  >
                    <span className="language-glyph latin">Aa</span>
                    <span>
                      English <small>English</small>
                    </span>
                    {language === "en" && <Check size={14} />}
                  </button>
                </div>
              </fieldset>
              <fieldset disabled={busy}>
                <legend>Give me</legend>
                <div className="segmented output-mode">
                  <button
                    type="button"
                    className={action === "transcribe" ? "selected" : ""}
                    onClick={() => setAction("transcribe")}
                    aria-pressed={action === "transcribe"}
                  >
                    <FileText size={16} /> Transcript
                  </button>
                  <button
                    type="button"
                    className={action === "translate" ? "selected" : ""}
                    onClick={() => setAction("translate")}
                    aria-pressed={action === "translate"}
                  >
                    <Languages size={17} /> Translation
                  </button>
                </div>
                <p className="mode-caption">
                  {action === "translate"
                    ? `${names[language]} speech, ${names[language === "th" ? "en" : "th"]} text. Meaning intact.`
                    : "Your words, with a little room to breathe."}
                </p>
              </fieldset>
              <div
                className={`microphone-zone ${status === "recording" ? "is-recording" : ""}`}
              >
                <div className="mic-halo">
                  <div className="mic-orbit" />
                  <button
                    className="mic-button"
                    aria-label={
                      status === "recording"
                        ? "Stop recording"
                        : status === "processing"
                          ? "Processing recording"
                          : "Start recording"
                    }
                    disabled={
                      status === "starting" ||
                      status === "processing" ||
                      status === "connecting"
                    }
                    onClick={() =>
                      status === "recording"
                        ? void stop()
                        : connected
                          ? void record()
                          : setSettings(true)
                    }
                  >
                    {["starting", "processing"].includes(status) ? (
                      <LoaderCircle className="spin" size={31} />
                    ) : status === "recording" ? (
                      <Square size={26} fill="currentColor" />
                    ) : (
                      <Mic size={33} strokeWidth={1.7} />
                    )}
                  </button>
                </div>
                <div className="waveform" aria-hidden="true">
                  {Array.from({ length: 35 }, (_, i) => (
                    <span
                      key={i}
                      style={{
                        height:
                          status === "recording"
                            ? `${Math.min(38, 5 + Math.abs(Math.sin(i * 1.9 + seconds)) * level * 450)}px`
                            : `${3 + Math.abs(Math.sin(i * 1.3)) * 7}px`,
                        opacity: status === "recording" ? 0.9 : 0.26,
                      }}
                    />
                  ))}
                </div>
                <strong className="record-state">
                  {status === "recording"
                    ? "Listening to you…"
                    : status === "starting"
                      ? "Opening your microphone…"
                      : status === "processing"
                        ? stage === "translating"
                          ? "Finding the translation…"
                          : "Putting it into words…"
                        : "A tap. A thought. That’s it."}
                </strong>
                <p className="record-hint">
                  {status === "recording"
                    ? `${time(seconds)} / 02:00 · Tap to finish`
                    : status === "processing"
                      ? "Your PC is taking care of it."
                      : connected
                        ? "Tap the mic and speak naturally"
                        : "Connect your PC, then tap to speak"}
                </p>
              </div>
              {busy && (
                <button className="cancel-button" onClick={() => cancel()}>
                  Cancel recording
                </button>
              )}
              <div className="record-footer">
                <ShieldCheck size={14} />
                <span>Processed on your PC</span>
                <span className="footer-separator" />
                <span>Up to 2 minutes</span>
              </div>
            </section>
            <section className="text-card" aria-labelledby="text-heading">
              <div className="card-heading">
                <span className="section-icon">
                  <FileText size={17} />
                </span>
                <h2 id="text-heading">A space for your words</h2>
                <span className="result-badge">
                  {result?.translation ? "TRANSLATION" : "TRANSCRIPT"}
                </span>
              </div>
              <div className="text-toolbar">
                <div className="result-tabs">
                  <button
                    className={resultTab === "output" ? "current" : ""}
                    onClick={() => setResultTab("output")}
                  >
                    {result?.translation
                      ? names[result.language === "th" ? "en" : "th"]
                      : "Your text"}
                    {(result?.translation || partial) && (
                      <span className="tiny-dot" />
                    )}
                  </button>
                  {result?.translation && (
                    <button
                      className={resultTab === "original" ? "current" : ""}
                      onClick={() => setResultTab("original")}
                    >
                      Original · {names[result.language]}
                    </button>
                  )}
                </div>
                <button
                  className="icon-button"
                  title="Clear text"
                  aria-label="Clear text"
                  disabled={!output || busy}
                  onClick={() => {
                    setResult(null);
                    setPartial("");
                  }}
                >
                  <RotateCcw size={15} />
                </button>
              </div>
              <div className={`text-content ${output ? "has-text" : ""}`}>
                {output ? (
                  <textarea
                    aria-label="Recognized text"
                    readOnly
                    value={output}
                    spellCheck={false}
                  />
                ) : (
                  <div className="empty-state">
                    <div className="paper-illustration" aria-hidden="true">
                      <span className="paper-line" />
                      <span className="paper-line" />
                      <span className="paper-line short" />
                      <span className="paper-mic">
                        <AudioLines size={25} />
                      </span>
                      <span className="paper-spark">✦</span>
                    </div>
                    <h3>Good thoughts start here.</h3>
                    <p>
                      Record something. Your transcript
                      <br />
                      will appear in this space.
                    </p>
                    <span className="empty-languages">
                      ไทย <span>↔</span> English
                    </span>
                  </div>
                )}
              </div>
              <div className="text-actions">
                <span className="word-count">
                  {output
                    ? `${output.length.toLocaleString()} characters`
                    : "Ready when you are"}
                  {partial && !result && (
                    <span className="draft-label"> · Live draft</span>
                  )}
                </span>
                <div>
                  <button
                    className="icon-button download-button"
                    title="Download text"
                    aria-label="Download text"
                    onClick={download}
                    disabled={!result?.text || busy}
                  >
                    <Download size={17} />
                  </button>
                  <button
                    className="copy-button"
                    onClick={() => void copy()}
                    disabled={!output}
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}{" "}
                    {copied ? "Copied" : "Copy text"}
                  </button>
                </div>
              </div>
            </section>
          </div>
          <div className="under-studio">
            <span>
              <Headphones size={15} />
              {language === "th"
                ? "Thai text appears as you speak."
                : "English text appears after you stop."}{" "}
              {action === "translate" &&
                "Translation follows the completed transcript."}
            </span>
            <span className="keyboard-tip">Just speak naturally.</span>
          </div>
          <section className="engine-card">
            <div className={`engine-icon ${connected ? "connected" : ""}`}>
              <Monitor size={22} />
            </div>
            <div className="engine-info">
              <h3>
                {connected
                  ? "Your PC is doing the thinking."
                  : "Your own little voice studio."}
              </h3>
              <p>
                {connected
                  ? `${gpu || "NVIDIA GPU"} · Thai & English${translationReady ? " · Translation ready" : ""}`
                  : "Connect your home PC to turn your voice into something useful."}
              </p>
            </div>
            <div className="engine-state">
              {connected ? (
                <>
                  <span className="status-dot" /> GPU ready
                </>
              ) : (
                <button onClick={() => setSettings(true)}>
                  Set up connection <Settings2 size={15} />
                </button>
              )}
            </div>
          </section>
          <footer className="page-footer">
            <span>Made for your train of thought.</span>
            <span>
              {sessions
                ? `${sessions} ${sessions === 1 ? "thought" : "thoughts"} captured this session`
                : "No audio history. No cloud AI."}
              <span className="footer-tiny-dot" /> Remote Wispr
            </span>
          </footer>
        </main>
      </div>
      {(settings || guide) && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSettings(false);
              setGuide(false);
            }
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <button
              className="modal-close icon-button"
              aria-label="Close dialog"
              onClick={() => {
                setSettings(false);
                setGuide(false);
              }}
            >
              <X size={21} />
            </button>
            <span className="modal-icon">
              {guide ? <CircleHelp size={25} /> : <Monitor size={25} />}
            </span>
            <h2 id="modal-title">
              {guide ? "Your voice. Your PC." : "Bring your PC into the loop."}
            </h2>
            <p className="modal-description">
              {guide
                ? "A private place to turn Thai or English speech into text, wherever you are."
                : "Keep Tailscale connected on this device and your home PC. Your voice takes the private route."}
            </p>
            {guide ? (
              <>
                <ol className="setup-steps">
                  <li>
                    <strong>Start your home studio</strong>
                    <p>
                      Run the Remote Wispr gateway on your GPU PC and wait for
                      the models to be ready.
                    </p>
                  </li>
                  <li>
                    <strong>Make the private connection</strong>
                    <p>
                      Turn on Tailscale on both devices. Open Connection and
                      enter your PC’s HTTPS address and pairing key.
                    </p>
                  </li>
                  <li>
                    <strong>Make it yours</strong>
                    <p>
                      Choose Thai or English, then transcript or translation.
                      Tap the microphone, speak, and tap again to finish.
                    </p>
                  </li>
                </ol>
                <p className="modal-footnote">
                  Keep the app open while recording. Text is kept only in this
                  tab until you clear it or close the page.
                </p>
                <button
                  className="primary-button"
                  onClick={() => {
                    setGuide(false);
                    setSettings(true);
                  }}
                >
                  Connect your PC
                </button>
              </>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  connect();
                }}
              >
                <label className="input-label" htmlFor="gateway">
                  Your PC’s Tailscale address
                </label>
                <input
                  id="gateway"
                  type="url"
                  placeholder="https://your-pc.your-tailnet.ts.net"
                  autoComplete="url"
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                  required
                />
                <p className="input-help">
                  Use the HTTPS address shown by Tailscale Serve.
                </p>
                <label className="input-label" htmlFor="pairing">
                  Pairing code or key
                </label>
                <input
                  id="pairing"
                  type={/^\d{0,6}$/.test(key) ? "text" : "password"}
                  inputMode={/^\d{0,6}$/.test(key) ? "numeric" : "text"}
                  placeholder="Enter the 6-digit code from your PC"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                  onPaste={(event) => {
                    const pasted =
                      event.clipboardData.getData("text/plain") ||
                      event.clipboardData.getData("text");
                    if (!pasted) return;
                    try {
                      const normalized = normalizePairingKey(pasted);
                      event.preventDefault();
                      setKey(normalized);
                      setError("");
                    } catch {
                      // Keep native Safari paste available; validate on Connect.
                    }
                  }}
                  required
                />
                <p className="input-help">
                  Use a one-time code generated on your PC. Codes last 10
                  minutes. You can also paste the GATEWAY_TOKEN value or line
                  from .env.gateway.
                </p>
                {error && (
                  <p className="modal-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="primary-button"
                  type="submit"
                  disabled={status === "connecting"}
                >
                  {status === "connecting" ? (
                    <LoaderCircle size={17} className="spin" />
                  ) : (
                    <Radio size={17} />
                  )}{" "}
                  {status === "connecting" ? "Connecting…" : "Connect to my PC"}
                </button>
                {connected && (
                  <button
                    className="disconnect-button"
                    type="button"
                    onClick={() => {
                      disconnect();
                      sessionStorage.removeItem("wispr.key");
                      setKey("");
                    }}
                  >
                    <Power size={14} /> Disconnect this device
                  </button>
                )}
                <div className="modal-footnote">
                  <ShieldCheck size={15} />
                  <span>
                    Only paired devices on your Tailscale network can use your
                    PC. No cloud speech services.
                  </span>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
