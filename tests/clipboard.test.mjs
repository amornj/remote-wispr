import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareAutoCopy } from "../src/clipboard.mjs";
class Item {
  constructor(content) {
    this.content = content;
  }
}

test("explicit re-copy cancels any late automatic write fallback", async () => {
  let rejectOriginal;
  const writes = [];
  const clipboard = {
    write: () =>
      new Promise((resolve, reject) => {
        rejectOriginal = reject;
      }),
    writeText: async (text) => {
      writes.push(text);
    },
  };
  const automatic = prepareAutoCopy(clipboard, Item);
  const originalWrite = automatic.finish("Original captured text");
  automatic.cancel();
  await clipboard.writeText("User's edited text");
  rejectOriginal(new Error("Superseded by explicit Copy"));
  assert.equal(await originalWrite, false);
  assert.deepEqual(writes, ["User's edited text"]);
});

test("an unanswered browser clipboard permission request falls back to manual copy", async () => {
  const clipboard = {
    write: () => new Promise(() => {}),
    writeText: () => new Promise(() => {}),
  };
  assert.equal(
    await prepareAutoCopy(clipboard, Item).finish("Final text"),
    false,
  );
});
test("iPhone clipboard write starts in the gesture and resolves to the final translation later", async () => {
  let gesture = true,
    copied = "",
    invoked = false;
  const clipboard = {
    write(items) {
      assert.ok(gesture);
      invoked = true;
      return items[0].content["text/plain"].then(async (blob) => {
        copied = await blob.text();
      });
    },
  };
  const pending = prepareAutoCopy(clipboard, Item);
  assert.ok(invoked);
  assert.equal(copied, "");
  gesture = false;
  assert.equal(await pending.finish("สวัสดี — translated result"), true);
  assert.equal(copied, "สวัสดี — translated result");
});
test("falls back to text writes when promised clipboard items are denied", async () => {
  let copied;
  const clipboard = {
    write: () => Promise.reject(new Error("Denied")),
    writeText: async (text) => {
      copied = text;
    },
  };
  assert.equal(
    await prepareAutoCopy(clipboard, Item).finish("Final transcript"),
    true,
  );
  assert.equal(copied, "Final transcript");
});
test("blocked clipboard requests require manual copying and cancellation never writes empty text", async () => {
  const clipboard = {
    write: (items) => items[0].content["text/plain"],
    writeText() {
      throw new Error("Denied");
    },
  };
  const pending = prepareAutoCopy(clipboard, Item);
  pending.cancel();
  assert.equal(await pending.finish("cancelled result"), false);
  assert.equal(
    await prepareAutoCopy(
      {
        writeText() {
          throw new Error("Denied");
        },
      },
      undefined,
    ).finish("Text"),
    false,
  );
});
