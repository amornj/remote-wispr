export type AutoCopy = {
  finish(text: string): Promise<boolean>;
  cancel(): void;
};
export function prepareAutoCopy(): AutoCopy;
