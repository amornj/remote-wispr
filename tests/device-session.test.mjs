import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createDeviceSessions } from "../gateway/device-session.mjs";
const secret = "test-gateway-key-with-enough-entropy";

test("remembered devices authenticate after years and gateway restarts", () => {
  let now = Date.now();
  const sessions = createDeviceSessions({ secret, now: () => now });
  const credential = sessions.issue();
  now += 10 * 365 * 24 * 60 * 60 * 1000;
  assert.ok(
    createDeviceSessions({ secret, now: () => now }).verify(credential),
  );
  assert.equal(
    createDeviceSessions({ secret: secret + "rotated" }).verify(credential),
    false,
  );
  assert.equal(sessions.verify(credential + "tampered"), false);
});

test("existing signed sessions migrate while expired sessions and numeric codes fail", () => {
  const now = Date.now();
  const legacy = (exp) => {
    const payload = Buffer.from(
      JSON.stringify({ nonce: "test-nonce", exp }),
    ).toString("base64url");
    const signature = createHmac("sha256", secret)
      .update(`remote-wispr-session:${payload}`)
      .digest("base64url");
    return `rw1.${payload}.${signature}`;
  };
  const sessions = createDeviceSessions({ secret, now: () => now });
  assert.ok(sessions.verify(legacy(now + 10000)));
  for (const value of [
    legacy(now),
    "123456",
    null,
    "",
    "rw2.bad.bad",
    "a".repeat(257),
  ])
    assert.equal(sessions.verify(value), false);
});
