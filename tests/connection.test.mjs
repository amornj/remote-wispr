import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadConnection,
  saveConnection,
  forgetConnection,
} from "../src/connection.mjs";
function store() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}
const connection = {
  endpoint: "https://pc.tailnet.ts.net",
  credential: "rw2." + "a".repeat(90),
};
test("closing the tab and reopening with fresh session storage keeps authentication", () => {
  const local = store(),
    oldTab = store();
  assert.ok(saveConnection(local, oldTab, connection));
  assert.deepEqual(loadConnection(local, store()), connection);
  forgetConnection(local, store());
  assert.equal(loadConnection(local, store()).credential, "");
});
test("old session storage login upgrades to permanent browser storage", () => {
  const local = store(),
    session = store();
  local.setItem("wispr.endpoint", connection.endpoint);
  session.setItem("wispr.key", connection.credential);
  assert.deepEqual(loadConnection(local, session), connection);
  saveConnection(local, session, connection);
  assert.equal(session.getItem("wispr.key"), null);
  assert.deepEqual(loadConnection(local, store()), connection);
});
test("blocked or corrupt storage does not break startup", () => {
  const blocked = {
    getItem() {
      throw new Error("Blocked");
    },
    setItem() {
      throw new Error("Blocked");
    },
    removeItem() {
      throw new Error("Blocked");
    },
  };
  assert.equal(
    loadConnection(blocked, blocked, connection.endpoint).credential,
    "",
  );
  assert.equal(saveConnection(blocked, blocked, connection), false);
  assert.doesNotThrow(() => forgetConnection(blocked, blocked));
  const local = store();
  local.setItem("wispr.connection", "{bad-json");
  assert.equal(loadConnection(local, store()).credential, "");
});
