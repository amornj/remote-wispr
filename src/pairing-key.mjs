/** Read a pasted gateway key without changing its case or the server credential. */
export function normalizePairingKey(input) {
  let value = input.replace(/[\u200b-\u200d\u2060\ufeff]/g, "").trim();
  const assignments = [
    ...value.matchAll(/^\s*(?:export\s+)?GATEWAY_TOKEN\s*=\s*(.*)$/gm),
  ];
  if (assignments.length > 1) {
    throw new Error("Paste one GATEWAY_TOKEN line, or only its key value.");
  }
  if (assignments.length === 1) value = assignments[0][1].trim();

  for (const [left, right] of [
    ['"', '"'],
    ["'", "'"],
    ["“", "”"],
    ["‘", "’"],
  ]) {
    if (value.startsWith(left) && value.endsWith(right)) {
      value = value.slice(1, -1).trim();
      break;
    }
  }

  // Generated keys cannot contain whitespace. Recover a key wrapped by a
  // mobile clipboard without rewriting custom credentials with interior spaces.
  const compact = value.replace(/\s/g, "");
  if (/^\d{6}$/.test(compact)) return compact;
  if (/^[A-Za-z0-9_-]{43}$/.test(compact)) value = compact;
  if (!value)
    throw new Error(
      "Enter the 6-digit pairing code from your PC, or paste your gateway key.",
    );
  if (/^[A-Z_][A-Z0-9_]*\s*=/.test(value) || /[\r\n]/.test(value)) {
    throw new Error(
      "Use GATEWAY_TOKEN from the Remote Wispr .env.gateway file.",
    );
  }
  if (value.length < 24 || value.length > 256) {
    throw new Error(
      "Enter the complete 6-digit code, or paste the 43-character gateway key from .env.gateway.",
    );
  }
  return value;
}
