export function shortcutLanguage(event) {
  if (event.code === "AltRight") return "th";
  if (event.code === "ControlRight") return "en";
  return null;
}
export function isTypingTarget(target) {
  return !!target?.closest?.(
    "input,textarea,select,[contenteditable]:not([contenteditable='false'])",
  );
}

export function createHoldToTalk({ getStatus, start, release }) {
  let held = null;
  return {
    down(event) {
      const language = shortcutLanguage(event);
      if (!language || isTypingTarget(event.target)) return;
      event.preventDefault();
      if (event.repeat || held || getStatus() !== "ready") return;
      held = event.code;
      start(language);
    },
    up(event) {
      if (!held || (event && event.code !== held)) return;
      event?.preventDefault();
      held = null;
      release();
    },
    reset() {
      held = null;
    },
  };
}
