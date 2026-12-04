import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePairingKey } from "../src/pairing-key.mjs";
const key = "A".repeat(20) + "b".repeat(20) + "_-9";
test("accepts a six-digit one-time code including a leading zero", () => {
  assert.equal(normalizePairingKey(" 012345 "), "012345");
  assert.equal(normalizePairingKey("012 345"), "012345");
  assert.equal(normalizePairingKey("“012345”"), "012345");
  assert.throws(() => normalizePairingKey("12345"));
});

test("accepts the exact key and preserves its case", () => {
  assert.equal(normalizePairingKey(key), key);
  assert.notEqual(normalizePairingKey(key.toLowerCase()), key);
});
test("extracts the gateway key from env assignments and a pasted env file", () => {
  for (const value of [
    `GATEWAY_TOKEN=${key}`,
    `export GATEWAY_TOKEN = '${key}'`,
    `GATEWAY_HOST=127.0.0.1\r\nGATEWAY_TOKEN=${key}\r\nGATEWAY_PORT=8787`,
  ])
    assert.equal(normalizePairingKey(value), key);
});
test("recovers quoted values and mobile clipboard formatting", () => {
  for (const value of [
    `"${key}"`,
    `“${key}”`,
    `‘${key}’`,
    `\u200b${key}\ufeff`,
    `${key.slice(0, 20)}\n${key.slice(20)}`,
  ]) {
    assert.equal(normalizePairingKey(value), key);
  }
});
test("rejects incomplete keys, ambiguous assignments, and a different env variable", () => {
  for (const value of [
    "",
    "short",
    "••••••••••",
    `GATEWAY_TOKEN=${key}\nGATEWAY_TOKEN=${key}`,
    `OTHER_TOKEN=${key}`,
  ]) {
    assert.throws(() => normalizePairingKey(value));
  }
});
test("preserves custom credentials with interior spaces", () => {
  const custom = "a custom gateway credential with spaces";
  assert.equal(normalizePairingKey(custom), custom);
});
