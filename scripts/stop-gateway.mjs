const response = await fetch(
  `http://127.0.0.1:${process.env.GATEWAY_PORT || 8787}/shutdown`,
  {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GATEWAY_TOKEN}` },
    signal: AbortSignal.timeout(5000),
  },
);
if (!response.ok)
  throw new Error(
    "Gateway could not shut down. Stop its foreground process instead.",
  );
console.log(
  "Gateway shutdown requested. Its owned speech and translation processes will stop.",
);
