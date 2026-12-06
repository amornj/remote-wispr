import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { createGateway } from "../gateway/server.mjs";
import { normalizePairingKey } from "../src/pairing-key.mjs";
const token = "test-key-that-is-long-enough-and-private";
const origin = "http://127.0.0.1:5173";
async function fixture(t) {
  const operations = [];
  const speech = {
    ready: true,
    gpu: "test GPU",
    async send(value) {
      operations.push(value.op);
      return value.op === "finish"
        ? { text: "สวัสดี", language: "th" }
        : value.op === "audio"
          ? { partial: "สวัสดี" }
          : {};
    },
  };
  const translator = { ready: true, translate: async () => "Hello" };
  const gateway = createGateway({
    speech,
    translator,
    token,
    origins: [origin],
  });
  gateway.server.listen(0, "127.0.0.1");
  await once(gateway.server, "listening");
  t.after(() => gateway.close());
  const address = `ws://127.0.0.1:${gateway.server.address().port}/ws`;
  async function client(key = token) {
    const socket = new WebSocket(address, { origin });
    const messages = [],
      waiting = [];
    socket.on("message", (data) => {
      const message = JSON.parse(data);
      const found = waiting.findIndex((item) => item.type === message.type);
      if (found >= 0) waiting.splice(found, 1)[0].resolve(message);
      else messages.push(message);
    });
    socket.next = (type) => {
      const found = messages.findIndex((item) => item.type === type);
      if (found >= 0) return Promise.resolve(messages.splice(found, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Missing ${type}`)),
          3000,
        );
        timer.unref();
        waiting.push({
          type,
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          },
        });
      });
    };
    socket.json = (value) => socket.send(JSON.stringify(value));
    await once(socket, "open");
    socket.json({ type: "auth", key });
    if (key === token) socket.hello = await socket.next("hello");
    return socket;
  }
  return { client, operations, address, speech, translator };
}
test("authenticates and streams source text plus translation", async (t) => {
  const f = await fixture(t),
    socket = await f.client();
  socket.json({ type: "start", language: "th", action: "translate" });
  await socket.next("started");
  socket.send(Buffer.alloc(6400));
  assert.equal((await socket.next("partial")).text, "สวัสดี");
  socket.json({ type: "finish" });
  assert.equal((await socket.next("transcript")).text, "สวัสดี");
  assert.equal((await socket.next("result")).translation, "Hello");
  assert.deepEqual(f.operations, ["start", "audio", "finish"]);
  socket.close();
});
test("rejects a wrong pairing key without touching the worker", async (t) => {
  const f = await fixture(t),
    socket = await f.client("incorrect");
  const [code] = await once(socket, "close");
  assert.equal(code, 4401);
  assert.deepEqual(f.operations, []);
});

test("translates corrected text after capture in either direction without recording again", async (t) => {
  const f = await fixture(t);
  const calls = [];
  f.translator.translate = async (text, language) => {
    calls.push({ text, language });
    return language === "th" ? "Corrected translation" : "คำแปลแก้ไข";
  };
  const socket = await f.client();
  socket.json({ type: "start", language: "th", action: "transcribe" });
  await socket.next("started");
  socket.json({ type: "finish" });
  await socket.next("result");
  for (const [id, language, text] of [
    [1, "th", "แก้ไขต้นฉบับ"],
    [2, "en", "Corrected transcript"],
  ]) {
    socket.json({ type: "translate", id, language, text });
    const response = await socket.next("translated");
    assert.equal(response.id, id);
    assert.equal(response.text, text);
    assert.equal(response.language, language);
    assert.ok(response.translation);
  }
  assert.deepEqual(calls, [
    { text: "แก้ไขต้นฉบับ", language: "th" },
    { text: "Corrected transcript", language: "en" },
  ]);
  assert.deepEqual(f.operations, ["start", "finish"]);
  socket.close();
});

test("failed or invalid text translation preserves the connection for retry", async (t) => {
  const f = await fixture(t),
    socket = await f.client();
  f.translator.translate = async () => {
    throw new Error("Model failed");
  };
  socket.json({
    type: "translate",
    id: 1,
    language: "en",
    text: "Edited transcript",
  });
  assert.equal(
    (await socket.next("translation-error")).message,
    "Model failed",
  );
  for (const [id, text] of [
    [2, ""],
    [3, "a".repeat(12001)],
  ]) {
    socket.json({ type: "translate", id, language: "en", text });
    assert.equal((await socket.next("translation-error")).id, id);
  }
  f.translator.translate = async () => "Recovered";
  socket.json({
    type: "translate",
    id: 4,
    language: "en",
    text: "Edited transcript",
  });
  assert.equal((await socket.next("translated")).translation, "Recovered");
  assert.deepEqual(f.operations, []);
  socket.close();
});

test("post-capture translation cannot interrupt another device's recording", async (t) => {
  const f = await fixture(t),
    recording = await f.client(),
    editor = await f.client();
  recording.json({ type: "start", language: "en", action: "transcribe" });
  await recording.next("started");
  editor.json({
    type: "translate",
    id: 1,
    language: "en",
    text: "Edited transcript",
  });
  assert.match(
    (await editor.next("translation-error")).message,
    /another request/,
  );
  assert.deepEqual(f.operations, ["start"]);
  recording.json({ type: "cancel" });
  await recording.next("cancelled");
  recording.close();
  editor.close();
});
test("formatted clipboard input authenticates after client normalization", async (t) => {
  const f = await fixture(t);
  for (const input of [
    `GATEWAY_TOKEN=${token}`,
    `“${token}”`,
    `GATEWAY_TOKEN='${token}'`,
  ]) {
    const socket = await f.client(normalizePairingKey(input));
    socket.json({ type: "status" });
    assert.equal((await socket.next("status")).ready, true);
    socket.close();
    await once(socket, "close");
  }
  assert.deepEqual(f.operations, []);
});
test("token login remembers a device without numeric codes or gateway administration access", async (t) => {
  const f = await fixture(t);
  const url = f.address.replace("ws:", "http:").replace("/ws", "/pairing-code");
  const forbidden = await fetch(url, { method: "POST" });
  assert.equal(forbidden.status, 404);
  await forbidden.text();
  const browser = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Origin: origin },
  });
  assert.equal(browser.status, 404);
  await browser.text();
  const removed = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(removed.status, 404);
  await removed.text();
  const device = await f.client();
  const hello = device.hello;
  assert.ok(hello.ready && typeof hello.sessionKey === "string");
  device.close();
  await once(device, "close");
  const repeated = await f.client("123456");
  assert.equal((await once(repeated, "close"))[0], 4401);
  const resumed = await f.client(hello.sessionKey);
  assert.equal((await resumed.next("hello")).ready, true);
  const noAdmin = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${hello.sessionKey}` },
  });
  assert.equal(noAdmin.status, 404);
  await noAdmin.text();
  resumed.close();
  assert.deepEqual(f.operations, []);
});
test("rejects unknown origins before upgrading", async (t) => {
  const f = await fixture(t),
    socket = new WebSocket(f.address, { origin: "https://untrusted.example" });
  const [error] = await once(socket, "error");
  assert.match(error.message, /403/);
});
test("a second client cannot steal or cancel another recording", async (t) => {
  const f = await fixture(t),
    a = await f.client(),
    b = await f.client();
  a.json({ type: "start", language: "th", action: "transcribe" });
  await a.next("started");
  b.json({ type: "cancel" });
  await b.next("cancelled");
  b.json({ type: "start", language: "en", action: "transcribe" });
  assert.match((await b.next("error")).message, /another recording/);
  assert.deepEqual(f.operations, ["start"]);
  a.json({ type: "cancel" });
  await a.next("cancelled");
  b.json({ type: "start", language: "en", action: "transcribe" });
  await b.next("started");
  assert.deepEqual(f.operations, ["start", "cancel", "start"]);
  a.close();
  b.close();
});
test("translation failure preserves the completed source text", async (t) => {
  const f = await fixture(t);
  f.translator.translate = async () => {
    throw new Error("Translation failed.");
  };
  const socket = await f.client();
  socket.json({ type: "start", language: "th", action: "translate" });
  await socket.next("started");
  socket.send(Buffer.alloc(3200));
  socket.json({ type: "finish" });
  const result = await socket.next("result");
  assert.equal(result.text, "สวัสดี");
  assert.equal(result.translationError, "Translation failed.");
  socket.close();
});
test("malformed audio cancels the active worker and closes the session", async (t) => {
  const f = await fixture(t),
    socket = await f.client();
  socket.json({ type: "start", language: "th", action: "transcribe" });
  await socket.next("started");
  socket.send(Buffer.alloc(3));
  assert.match((await socket.next("error")).message, /limit/);
  await once(socket, "close");
  assert.deepEqual(f.operations, ["start", "cancel"]);
});
test("disconnect releases the worker before a subsequent recording", async (t) => {
  const f = await fixture(t),
    a = await f.client();
  a.json({ type: "start", language: "th", action: "transcribe" });
  await a.next("started");
  a.close();
  await once(a, "close");
  const b = await f.client();
  b.json({ type: "start", language: "en", action: "transcribe" });
  await b.next("started");
  assert.deepEqual(f.operations, ["start", "cancel", "start"]);
  b.close();
});
test("enforces the two-minute PCM byte limit", async (t) => {
  const f = await fixture(t),
    socket = await f.client();
  socket.json({ type: "start", language: "th", action: "transcribe" });
  await socket.next("started");
  for (let i = 0; i < 60; i++) {
    socket.send(Buffer.alloc(64000));
    await socket.next("partial");
  }
  socket.send(Buffer.alloc(2));
  assert.match((await socket.next("error")).message, /limit/);
  await once(socket, "close");
  assert.equal(f.operations.at(-1), "cancel");
});
test("does not accept audio before a recording is started", async (t) => {
  const f = await fixture(t),
    socket = await f.client();
  socket.send(Buffer.alloc(3200));
  assert.match((await socket.next("error")).message, /Start a recording/);
  await once(socket, "close");
  assert.deepEqual(f.operations, []);
});
test("shutdown requires a loopback Host, no browser Origin, and the pairing key", async (t) => {
  let stopped = false;
  const gateway = createGateway({
    speech: { ready: false },
    translator: { ready: false },
    token,
    origins: [origin],
    onShutdown: () => {
      stopped = true;
    },
  });
  gateway.server.listen(0, "127.0.0.1");
  await once(gateway.server, "listening");
  t.after(() => gateway.close());
  const url = `http://127.0.0.1:${gateway.server.address().port}/shutdown`;
  const post = (headers) =>
    new Promise((resolve, reject) => {
      const request = http.request(
        url,
        { method: "POST", headers },
        (response) => {
          response.resume();
          response.on("end", () => resolve(response.statusCode));
        },
      );
      request.on("error", reject);
      request.end();
    });
  for (const headers of [
    {},
    { Authorization: `Bearer ${token}`, Origin: origin },
    { Authorization: `Bearer ${token}`, Host: "example.ts.net" },
  ]) {
    assert.equal(await post(headers), 404);
    assert.equal(stopped, false);
  }
  assert.equal(await post({ Authorization: `Bearer ${token}` }), 200);
  await new Promise(setImmediate);
  assert.equal(stopped, true);
});
