export function shortcutLanguage(
  event: Pick<KeyboardEvent, "code">,
): "th" | "en" | null;
export function isTypingTarget(target: EventTarget | null): boolean;
export type HoldToTalk = {
  down(event: KeyboardEvent): void;
  up(event?: KeyboardEvent): void;
  reset(): void;
};
export function createHoldToTalk(options: {
  getStatus(): string;
  start(language: "th" | "en"): void;
  release(): void;
}): HoldToTalk;
