export type EditableResult = {
  text: string;
  language: "th" | "en";
  translation?: string;
  translationSource?: string;
};
export function capturedResult(message: EditableResult): EditableResult;
export function hasCurrentTranslation(result: EditableResult | null): boolean;
export function resultText(
  result: EditableResult,
  action: "transcribe" | "translate",
): string;
export function editResult(
  result: EditableResult,
  action: "transcribe" | "translate",
  text: string,
): EditableResult;
