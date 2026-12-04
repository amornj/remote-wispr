const response = await fetch(
  `http://127.0.0.1:${process.env.GATEWAY_PORT || 8787}/pairing-code`,
  {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GATEWAY_TOKEN}` },
    signal: AbortSignal.timeout(5000),
  },
);
if (!response.ok)
  throw new Error(
    "Could not generate a code. Start the updated gateway on this PC first.",
  );
const result = await response.json();
console.log(`Pairing code: ${result.code}`);
console.log(
  "Open https://remote-wispr.vercel.app on your phone and enter these 6 digits.",
);
console.log(
  "Valid once, for 24 hours. Keep Tailscale connected on both devices.",
);
console.log(`Expires: ${new Date(result.expiresAt).toLocaleString()}`);
