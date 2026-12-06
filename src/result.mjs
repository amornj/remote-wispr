export function capturedResult(message) {
  return {
    text: message.text,
    language: message.language,
    ...(typeof message.translation === "string"
      ? { translation: message.translation, translationSource: message.text }
      : {}),
  };
}

export function hasCurrentTranslation(result) {
  return (
    typeof result?.translation === "string" &&
    result.translationSource === result.text
  );
}

export function resultText(result, action) {
  return action === "translate" && hasCurrentTranslation(result)
    ? result.translation
    : result.text;
}

export function editResult(result, action, text) {
  if (action === "translate" && hasCurrentTranslation(result))
    return { ...result, translation: text };
  if (text === result.text) return result;
  return {
    ...result,
    text,
    translation: undefined,
    translationSource: undefined,
  };
}
