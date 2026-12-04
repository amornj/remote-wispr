// Call during the Stop gesture, before awaiting audio or network work. Safari
// accepts a promised Blob, allowing the final server result to arrive later.
export function prepareAutoCopy(
  clipboard = globalThis.navigator?.clipboard,
  Item = globalThis.ClipboardItem,
) {
  const bounded = (operation) =>
    new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), 1500);
      Promise.resolve(operation).then(
        () => {
          clearTimeout(timeout);
          resolve(true);
        },
        () => {
          clearTimeout(timeout);
          resolve(false);
        },
      );
    });
  let resolve,
    reject,
    settled = false,
    writing;
  if (clipboard?.write && Item) {
    const content = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    content.catch(() => {});
    try {
      writing = Promise.resolve(
        clipboard.write([new Item({ "text/plain": content })]),
      ).then(
        () => true,
        () => false,
      );
    } catch {
      /* Try writeText when the result arrives. */
    }
  }
  return {
    async finish(text) {
      if (settled) return false;
      settled = true;
      if (!text) {
        reject?.(new Error("No text to copy"));
        return false;
      }
      resolve?.(new Blob([text], { type: "text/plain" }));
      if (
        writing &&
        (await bounded(
          writing.then((ok) => {
            if (!ok) throw new Error("Clipboard denied");
          }),
        ))
      )
        return true;
      try {
        return await bounded(clipboard.writeText(text));
      } catch {
        return false;
      }
    },
    cancel() {
      if (!settled) {
        settled = true;
        reject?.(new Error("Recording cancelled"));
      }
    },
  };
}
