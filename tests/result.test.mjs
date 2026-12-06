import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capturedResult,
  editResult,
  hasCurrentTranslation,
  resultText,
} from "../src/result.mjs";

test("transcript and translation keep their own edits while switching views", () => {
  const captured = capturedResult({
    text: "สวัสดี",
    translation: "Hello",
    language: "th",
  });
  const edited = editResult(captured, "translate", "Hello there!");
  assert.equal(resultText(edited, "transcribe"), "สวัสดี");
  assert.equal(resultText(edited, "translate"), "Hello there!");
  assert.equal(captured.translation, "Hello");
});

test("correcting a transcript invalidates its old translation without changing the original captured object", () => {
  const captured = capturedResult({
    text: "Original sentence",
    translation: "ประโยคเดิม",
    language: "en",
  });
  const edited = editResult(captured, "transcribe", "Corrected sentence");
  assert.equal(edited.text, "Corrected sentence");
  assert.equal(edited.language, "en");
  assert.equal(hasCurrentTranslation(edited), false);
  assert.equal(resultText(captured, "translate"), "ประโยคเดิม");
});

test("clearing an editable translation does not unexpectedly restore the transcript", () => {
  const result = editResult(
    capturedResult({ text: "Hello", translation: "สวัสดี", language: "en" }),
    "translate",
    "",
  );
  assert.equal(resultText(result, "translate"), "");
  assert.equal(resultText(result, "transcribe"), "Hello");
});
