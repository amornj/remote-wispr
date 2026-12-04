import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shortcutLanguage,
  isTypingTarget,
  createHoldToTalk,
} from "../src/shortcuts.mjs";
test("only right-hand modifiers select dictation, including AltGr's Ctrl flag", () => {
  assert.equal(
    shortcutLanguage({ code: "AltRight", ctrlKey: true, altKey: true }),
    "th",
  );
  assert.equal(shortcutLanguage({ code: "ControlRight" }), "en");
  for (const code of ["AltLeft", "ControlLeft", "KeyA", "Enter"])
    assert.equal(shortcutLanguage({ code }), null);
  assert.equal(isTypingTarget(null), false);
});

test("hold-to-talk ignores repeats and other releases, but stops even if released during microphone startup", () => {
  let status = "ready";
  const events = [];
  const keys = createHoldToTalk({
    getStatus: () => status,
    start: (language) => {
      events.push(language);
      status = "starting";
    },
    release: () => events.push(`release:${status}`),
  });
  const event = (code, repeat = false, target = null) => ({
    code,
    repeat,
    target,
    preventDefault() {},
  });
  keys.down(event("AltRight"));
  keys.down(event("AltRight", true));
  keys.down(event("ControlRight"));
  keys.up(event("ControlRight"));
  keys.up(event("AltRight"));
  assert.deepEqual(events, ["th", "release:starting"]);
  status = "ready";
  keys.down(event("ControlRight"));
  status = "recording";
  keys.up();
  assert.deepEqual(events.slice(-2), ["en", "release:recording"]);
  status = "ready";
  keys.down(
    event("AltRight", false, { closest: () => ({ tagName: "INPUT" }) }),
  );
  assert.equal(events.length, 4);
});
