import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const equal = (a, b) => {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

// Device credentials survive restarts and expire only when the gateway key changes.
export function createDeviceSessions({ secret, now = Date.now }) {
  const sign = (context, payload) =>
    createHmac("sha256", secret)
      .update(`${context}:${payload}`)
      .digest("base64url");
  return {
    issue() {
      const nonce = randomBytes(32).toString("base64url");
      return `rw2.${nonce}.${sign("remote-wispr-device", nonce)}`;
    },
    verify(value) {
      if (typeof value !== "string" || value.length > 256) return false;
      const parts = value.split(".");
      if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1]))
        return false;
      if (parts[0] === "rw2")
        return (
          /^[A-Za-z0-9_-]{43}$/.test(parts[1]) &&
          equal(parts[2], sign("remote-wispr-device", parts[1]))
        );
      // Upgrade an already paired browser without asking for its token again.
      if (
        parts[0] !== "rw1" ||
        !equal(parts[2], sign("remote-wispr-session", parts[1]))
      )
        return false;
      try {
        const payload = JSON.parse(
          Buffer.from(parts[1], "base64url").toString("utf8"),
        );
        return (
          typeof payload.nonce === "string" &&
          Number.isSafeInteger(payload.exp) &&
          now() < payload.exp &&
          payload.exp <= now() + 30 * 24 * 60 * 60 * 1000
        );
      } catch {
        return false;
      }
    },
  };
}
