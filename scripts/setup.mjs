import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
const file = path.resolve(".env.gateway");
if (existsSync(file)) {
  console.log(
    "Existing .env.gateway preserved. Edit it to change the Advance folder or allowed website.",
  );
} else {
  const home =
    process.env.ADVANCE_HOME ||
    "C:/Users/User/projects/local-th-en/dist/LocalThEn-Advance-v2.0.0-Windows-x64";
  if (!existsSync(path.join(home, "speech_worker.py")))
    throw new Error(
      "Set ADVANCE_HOME to the extracted Local TH-EN Advance folder before running setup.",
    );
  const token = randomBytes(32).toString("base64url");
  const config = `ADVANCE_HOME=${JSON.stringify(home)}\nGATEWAY_HOST=127.0.0.1\nGATEWAY_PORT=8787\nGATEWAY_TOKEN=${token}\nALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,https://remote-wispr.vercel.app\nCHINDA_PORT=18396\n`;
  writeFileSync(file, config, { flag: "wx", mode: 0o600 });
  console.log(
    "Created private .env.gateway. Open it locally to find your pairing key. Never share or commit this file.",
  );
}
mkdirSync(".runtime", { recursive: true });
const home = readFileSync(file, "utf8").match(/^ADVANCE_HOME=(.+)$/m)?.[1];
console.log(`Advance folder configured: ${home}`);
console.log(
  "Next: npm run gateway, then run .\\scripts\\serve-tailscale.ps1 after installing Tailscale.",
);
