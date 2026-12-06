import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { createDeviceSessions } from "./device-session.mjs";

export const MAX_AUDIO_BYTES = 16000 * 2 * 120;
const MAX_QUEUED_BYTES = 16000 * 2 * 10;
const open = (ws) => ws.readyState === WebSocket.OPEN;
const send = (ws, value) => {
  if (open(ws)) ws.send(JSON.stringify(value));
};
function authorized(actual, expected) {
  if (typeof actual !== "string" || actual.length > 256) return false;
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createGateway({
  speech,
  translator,
  token,
  origins,
  onShutdown,
}) {
  if (!token || token.length < 24)
    throw new Error(
      "Set a pairing key with at least 24 characters. Run npm run setup.",
    );
  const allowed = new Set(origins);
  const sessions = createDeviceSessions({ secret: token });
  let owner = null;
  const httpServer = http.createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const localAdmin =
      req.method === "POST" &&
      !req.headers.origin &&
      /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "") &&
      authorized(req.headers.authorization?.replace(/^Bearer /, ""), token);
    if (req.url === "/shutdown" && localAdmin && onShutdown) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"stopping":true}');
      setImmediate(onShutdown);
    } else if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ service: "remote-wispr", version: 1 }));
    } else {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64000,
    perMessageDeflate: false,
  });
  httpServer.on("upgrade", (req, socket, head) => {
    if (
      req.url !== "/ws" ||
      !allowed.has(req.headers.origin) ||
      wss.clients.size >= 8
    ) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      wss.emit("connection", ws, req),
    );
  });
  wss.on("connection", (ws) => {
    let authenticated = false,
      bytes = 0,
      queued = 0,
      recording = false,
      mode = "th",
      action = "transcribe";
    let tasks = Promise.resolve(),
      durationTimer,
      aborted = false;
    const aborter = new AbortController();
    const authTimer = setTimeout(
      () => ws.close(4401, "Pairing required"),
      8000,
    );
    const fail = (message, close = false) => {
      send(ws, { type: "error", message });
      if (close) ws.close(4400, "Session ended");
    };
    ws.on("message", (data, binary) => {
      queued += data.length;
      if (queued > MAX_QUEUED_BYTES) {
        fail("Connection could not keep up. Record again.", true);
        return;
      }
      tasks = tasks
        .then(async () => {
          queued -= data.length;
          if (aborted || !open(ws)) return;
          if (!authenticated) {
            let message;
            try {
              message = binary ? null : JSON.parse(data.toString());
            } catch {
              /* Invalid first message. */
            }
            const existingCredential =
              message?.type === "auth" &&
              (authorized(message.key, token) || sessions.verify(message.key));
            if (!existingCredential) {
              ws.close(4401, "Gateway token rejected");
              return;
            }
            clearTimeout(authTimer);
            authenticated = true;
            send(ws, {
              type: "hello",
              ready: speech.ready,
              translationReady: translator.ready,
              gpu: speech.gpu,
              version: 1,
              sessionKey: message.key.startsWith("rw2.")
                ? message.key
                : sessions.issue(),
            });
            return;
          }
          if (binary) {
            if (!recording || owner !== ws)
              throw new Error("Start a recording before sending audio.");
            bytes += data.length;
            if (data.length % 2 || bytes > MAX_AUDIO_BYTES)
              throw new Error(
                "Recording limit reached. Keep recordings under two minutes.",
              );
            const result = await speech.send({
              op: "audio",
              pcm: data.toString("base64"),
            });
            if (result.partial)
              send(ws, { type: "partial", text: result.partial });
            return;
          }
          let message;
          try {
            message = JSON.parse(data.toString());
          } catch {
            throw new Error("Invalid session message.");
          }
          if (message.type === "status") {
            send(ws, {
              type: "status",
              ready: speech.ready,
              translationReady: translator.ready,
              gpu: speech.gpu,
              busy: !!owner,
            });
          } else if (message.type === "translate") {
            const rejectTranslation = (messageText) =>
              send(ws, {
                type: "translation-error",
                id: message.id,
                message: messageText,
              });
            if (
              !Number.isSafeInteger(message.id) ||
              message.id < 1 ||
              !["th", "en"].includes(message.language) ||
              typeof message.text !== "string" ||
              !message.text.trim() ||
              message.text.length > 12000
            ) {
              rejectTranslation(
                "Enter a transcript of 1–12,000 characters in Thai or English.",
              );
              return;
            }
            if (owner) {
              rejectTranslation(
                "Your PC is handling another request. Try again shortly.",
              );
              return;
            }
            if (!translator.ready) {
              rejectTranslation(
                "Translation model is unavailable. Restart the gateway.",
              );
              return;
            }
            owner = ws;
            try {
              const translation = await translator.translate(
                message.text,
                message.language,
                aborter.signal,
              );
              send(ws, {
                type: "translated",
                id: message.id,
                text: message.text,
                language: message.language,
                translation,
              });
            } catch (error) {
              rejectTranslation(
                error.message || "Translation failed. Try again.",
              );
            } finally {
              if (owner === ws) owner = null;
            }
          } else if (message.type === "start") {
            if (owner) {
              fail("Your PC is handling another recording. Try again shortly.");
              return;
            }
            if (
              !["th", "en"].includes(message.language) ||
              !["transcribe", "translate"].includes(message.action)
            )
              throw new Error(
                "Choose Thai or English and a valid output mode.",
              );
            if (!speech.ready) {
              fail("Speech models are unavailable. Restart the gateway.");
              return;
            }
            if (message.action === "translate" && !translator.ready) {
              fail("Translation model is unavailable. Restart the gateway.");
              return;
            }
            owner = ws;
            mode = message.language;
            action = message.action;
            bytes = 0;
            await speech.send({ op: "start", mode });
            recording = true;
            durationTimer = setTimeout(() => {
              fail("Recording timed out. Record again.", true);
            }, 125000);
            send(ws, { type: "started", language: mode, action });
          } else if (message.type === "finish") {
            if (owner !== ws || !recording)
              throw new Error("No recording is active.");
            recording = false;
            clearTimeout(durationTimer);
            send(ws, { type: "processing", stage: "transcribing" });
            const result = await speech.send({ op: "finish" });
            const text = result.text || "";
            send(ws, { type: "transcript", text, language: mode });
            if (action === "translate" && text && !aborted) {
              send(ws, { type: "processing", stage: "translating" });
              try {
                const translation = await translator.translate(
                  text,
                  mode,
                  aborter.signal,
                );
                send(ws, {
                  type: "result",
                  text,
                  translation,
                  language: mode,
                  target: mode === "th" ? "en" : "th",
                });
              } catch (error) {
                send(ws, {
                  type: "result",
                  text,
                  language: mode,
                  translationError: error.message,
                });
              }
            } else send(ws, { type: "result", text, language: mode });
            owner = null;
          } else if (message.type === "cancel") {
            if (owner === ws) {
              if (recording && speech.ready)
                await speech.send({ op: "cancel" });
              recording = false;
              owner = null;
              clearTimeout(durationTimer);
            }
            send(ws, { type: "cancelled" });
          } else throw new Error("Unknown session message.");
        })
        .catch(async (error) => {
          clearTimeout(durationTimer);
          if (owner === ws) {
            if (recording && speech.ready)
              try {
                await speech.send({ op: "cancel" });
              } catch {
                /* Worker is unavailable. */
              }
            recording = false;
            owner = null;
          }
          fail(error.message, true);
        });
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      clearTimeout(authTimer);
      clearTimeout(durationTimer);
      aborted = true;
      aborter.abort();
      // Cleanup runs behind in-flight GPU work. A second client cannot cancel
      // the active client's recording or take its worker before cleanup ends.
      tasks = tasks.finally(async () => {
        if (owner === ws) {
          if (recording && speech.ready)
            try {
              await speech.send({ op: "cancel" });
            } catch {
              /* Worker stopped. */
            }
          recording = false;
          owner = null;
        }
      });
    });
    ws.alive = true;
    ws.on("pong", () => {
      ws.alive = true;
    });
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 20000);
  heartbeat.unref();
  return {
    server: httpServer,
    close: async () => {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((resolve) => wss.close(resolve));
      if (httpServer.listening)
        await new Promise((resolve) => httpServer.close(resolve));
    },
  };
}
