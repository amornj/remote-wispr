import { readFileSync } from "node:fs";
import path from "node:path";
import { WebSocket } from "ws";
import { PcmResampler } from "../public/audio/resampler.mjs";

function wav(file) {
  const bytes = readFileSync(file);
  if (bytes.toString("ascii", 0, 4) !== "RIFF")
    throw new Error("Expected a WAV fixture.");
  let offset = 12,
    format,
    audio;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4),
      length = bytes.readUInt32LE(offset + 4);
    if (id === "fmt ")
      format = {
        encoding: bytes.readUInt16LE(offset + 8),
        channels: bytes.readUInt16LE(offset + 10),
        rate: bytes.readUInt32LE(offset + 12),
        bits: bytes.readUInt16LE(offset + 22),
      };
    if (id === "data") audio = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 8 + length + (length % 2);
  }
  if (!format || !audio || format.encoding !== 1 || format.bits !== 16)
    throw new Error("Expected 16-bit PCM WAV fixture.");
  const mono = new Float32Array(audio.length / 2 / format.channels);
  for (let i = 0; i < mono.length; i++)
    for (let ch = 0; ch < format.channels; ch++)
      mono[i] +=
        audio.readInt16LE((i * format.channels + ch) * 2) /
        32768 /
        format.channels;
  const samples = new PcmResampler(format.rate).process(mono);
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => pcm.writeInt16LE(sample, index * 2));
  return pcm;
}
const fixtureDirectory =
  process.env.FIXTURE_DIR ||
  "C:/Users/User/projects/local-th-en/macos/Tests/fixtures";
for (const [language, fixture] of [
  ["th", "thai.wav"],
  ["en", "english.wav"],
]) {
  for (const action of ["transcribe", "translate"]) {
    const pcm = wav(path.join(fixtureDirectory, fixture));
    await new Promise((resolve, reject) => {
      let partials = 0;
      const socket = new WebSocket("ws://127.0.0.1:8787/ws", {
        origin: "http://127.0.0.1:5173",
      });
      const timeout = setTimeout(() => {
        socket.terminate();
        reject(new Error("GPU smoke test timed out"));
      }, 240000);
      socket.on("open", () =>
        socket.send(
          JSON.stringify({ type: "auth", key: process.env.GATEWAY_TOKEN }),
        ),
      );
      socket.on("error", reject);
      socket.on("message", (bytes) => {
        const message = JSON.parse(bytes);
        if (message.type === "hello") {
          if (!message.ready || !message.translationReady) {
            reject(new Error("Gateway models are not ready."));
            socket.close();
            return;
          }
          socket.send(JSON.stringify({ type: "start", language, action }));
        }
        if (message.type === "started") {
          for (let i = 0; i < pcm.length; i += 6400)
            socket.send(pcm.subarray(i, i + 6400));
          socket.send(JSON.stringify({ type: "finish" }));
        }
        if (message.type === "partial") partials++;
        if (message.type === "error") {
          reject(new Error(message.message));
          socket.close();
        }
        if (message.type === "result") {
          clearTimeout(timeout);
          socket.close();
          if (
            !message.text ||
            (action === "translate" && !message.translation)
          ) {
            reject(new Error(message.translationError || "No GPU result."));
            return;
          }
          if (language === "th" && !/[\u0e00-\u0e7f]/.test(message.text)) {
            reject(new Error("Thai fixture returned no Thai."));
            return;
          }
          console.log(
            `PASS ${language} ${action}: ${message.text.length} source characters, ${message.translation?.length || 0} translated characters, ${partials} partials.`,
          );
          resolve();
        }
      });
      socket.on("close", () => clearTimeout(timeout));
    });
  }
}
