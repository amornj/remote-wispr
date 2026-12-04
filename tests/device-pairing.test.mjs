import { test } from "node:test";
import assert from "node:assert/strict";
import { createPairing } from "../gateway/pairing.mjs";
const secret = "test-master-key-with-enough-entropy-for-tests";
test("a six-digit code is single-use and yields a signed, restart-safe session", () => {
  const pairing = createPairing({ secret });
  const { code } = pairing.issue();
  assert.match(code, /^\d{6}$/);
  const session = pairing.redeem(code);
  assert.ok(session);
  assert.ok(pairing.verify(session));
  assert.equal(pairing.redeem(code), null);
  assert.ok(createPairing({ secret }).verify(session));
  assert.equal(
    createPairing({ secret: secret + "changed" }).verify(session),
    false,
  );
  assert.equal(pairing.verify(session + "changed"), false);
});
test("codes expire at exactly twenty-four hours", () => {
  let clock = Date.now();
  const pairing = createPairing({ secret, now: () => clock });
  const issued = pairing.issue();
  assert.equal(issued.expiresInSeconds, 86400);
  assert.equal(issued.expiresAt, clock + 86400000);
  clock += 86400000;
  assert.equal(pairing.redeem(issued.code), null);
});

test("codes remain valid until just before twenty-four hours", () => {
  let clock = Date.now();
  const pairing = createPairing({ secret, now: () => clock });
  const { code } = pairing.issue();
  clock += 86400000 - 1;
  assert.ok(pairing.redeem(code));
});
test("five incorrect code attempts invalidate the pending code", () => {
  const pairing = createPairing({ secret });
  const { code } = pairing.issue();
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal(pairing.redeem(wrong), null);
  assert.equal(pairing.redeem(code), null);
});
test("signed sessions expire after thirty days", () => {
  let clock = Date.now();
  const pairing = createPairing({ secret, now: () => clock });
  const session = pairing.redeem(pairing.issue().code);
  clock += 30 * 24 * 60 * 60 * 1000;
  assert.equal(pairing.verify(session), false);
});
test("arbitrary or malformed session values never authenticate", () => {
  const pairing = createPairing({ secret });
  for (const value of [
    null,
    "",
    "rw1.bad.bad",
    "123456",
    "rw1...",
    "a".repeat(257),
  ])
    assert.equal(pairing.verify(value), false);
});
