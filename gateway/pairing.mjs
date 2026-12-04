import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

const CODE_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const equal = (a, b) => {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Codes exist only in memory; sessions are signed by the local gateway key. */
export function createPairing({ secret, now = Date.now }) {
  let pending = null;
  const sign = (value) =>
    createHmac("sha256", secret)
      .update(`remote-wispr-session:${value}`)
      .digest("base64url");
  return {
    issue() {
      const code = String(randomInt(1000000)).padStart(6, "0");
      pending = { code, expiresAt: now() + CODE_TTL_MS, attempts: 0 };
      return {
        code,
        expiresAt: pending.expiresAt,
        expiresInSeconds: CODE_TTL_MS / 1000,
      };
    },
    redeem(code) {
      if (typeof code !== "string" || !/^\d{6}$/.test(code) || !pending)
        return null;
      if (now() >= pending.expiresAt || pending.attempts >= 5) {
        pending = null;
        return null;
      }
      pending.attempts++;
      if (!equal(code, pending.code)) {
        if (pending.attempts >= 5) pending = null;
        return null;
      }
      pending = null;
      const payload = Buffer.from(
        JSON.stringify({
          nonce: randomBytes(16).toString("base64url"),
          exp: now() + SESSION_TTL_MS,
        }),
      ).toString("base64url");
      return `rw1.${payload}.${sign(payload)}`;
    },
    verify(session) {
      if (typeof session !== "string" || session.length > 256) return false;
      const parts = session.split(".");
      if (
        parts.length !== 3 ||
        parts[0] !== "rw1" ||
        !/^[A-Za-z0-9_-]+$/.test(parts[1]) ||
        !equal(parts[2], sign(parts[1]))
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
          payload.exp <= now() + SESSION_TTL_MS
        );
      } catch {
        return false;
      }
    },
  };
}
