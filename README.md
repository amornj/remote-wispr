# Remote Wispr

A personal Thai and English voice workspace. The webapp runs on Vercel; audio travels from your browser over Tailscale to your own Windows GPU PC. Local TH-EN Advance performs recognition and optional translation. No cloud speech or translation API is used.

## What it does

Choose Speak Thai or Speak English and Transcript or Translation. Tap the mic, speak, then tap again to finish. On desktop, hold **Right Alt** for Thai or **Right Ctrl** for English and release to finish; the browser tab must be active. The selected output mode applies to either shortcut. Shortcuts are disabled in settings and text fields. Thai partial text appears while speaking. English Bark produces its cleaned transcript after Stop. ChindaMT translates completed transcripts in either direction. Translation failures preserve the source transcript.

The initial recording result is copied automatically. After capture, edit the text directly or tap **Transcript** / **Translation** to switch versions without recording again. Translation uses the current corrected transcript; editing the transcript invalidates an older translation. Edits to a translation are retained when switching back and forth. Edits and mode changes leave the clipboard untouched: tap **Copy** to replace the initially copied text with the version you want.

The initial clipboard request starts during the Stop tap or shortcut release, allowing Safari to receive the result asynchronously. If the browser blocks clipboard access, the result stays visible and **Copy** remains available. The main screen fits the phone viewport; long results scroll inside the text area.

Tap **Save** beside the copy status to keep the currently displayed text, including edits, as a note on this device. Open **Review** using the notebook icon before the connection indicator. Notes are grouped by the device's local date, newest first. Select individual notes or **Select all**, then use **Copy selected**, **Copy all**, **Delete selected**, or **Delete all**. Both copy actions put the oldest note first in the clipboard, regardless of selection order. Deletion offers **Undo** while Review stays open. Review and copying saved notes work without a PC connection. Saving does not change the clipboard.

Saved notes stay in this browser's local storage across closures and are not synced between devices. Clearing the site's browser data removes its notes. Storage failures are reported without overwriting existing saved notes.

Recordings are limited to two minutes. Keep the page open and the PC awake. Backgrounding the page stops microphone recording. Audio and transcripts are not saved by the gateway. Unsaved results remain in browser memory until cleared, reloaded, or closed. The endpoint and a signed device credential are remembered in browser local storage. Reopening the app reconnects automatically without entering the gateway token again. The gateway token is never sent to Vercel.

## Requirements

- Node.js 22.12+ on the Windows PC (Node 24 recommended).
- Complete extracted **Local TH-EN Advance v2.0.0** folder, including private Python, Typhoon, Bark Clean, ChindaMT, and llama.cpp. [Advance project](https://github.com/amornj/local-th-en).
- Compatible NVIDIA GPU and driver. The target is RTX 5070 Ti 16 GB. Typhoon and Bark use CUDA; Chinda uses full Vulkan GPU offload. There is no CPU inference fallback.
- Tailscale installed, signed in, and connected on the PC and each recording device.

## Start the local gateway

```powershell
npm ci
npm run setup
# Edit .env.gateway if your Advance folder is elsewhere.
npm run gateway
```

Wait for `Ready: Thai + English speech on CUDA, translation fully offloaded to Vulkan.` The gateway binds only to `127.0.0.1:8787`. Its Chinda server uses a separate loopback port, `18396`, leaving Advance's `18395` configuration intact. Quit the Advance desktop app before running this companion to avoid loading duplicate GPU models. The gateway starts its own worker and reuses the files, not the desktop app's private process.

The setup command generates a random 43-character key in the ignored **.env.gateway** file. Paste its `GATEWAY_TOKEN` value once into **Gateway token** in the connection settings, then choose **Save & connect**. Pasting the whole `GATEWAY_TOKEN=...` line or a quoted value also works. Only an authenticated device credential is persisted. Do not commit the env file or put its key in a Vercel environment variable. To revoke remembered devices, change the key and restart the gateway.

For a hidden background process:

```powershell
.\scripts\start-gateway.ps1 -Background
# Startup status: .runtime/gateway.log and .runtime/gateway-error.log
```

Use `npm run gateway:stop` to shut down a background gateway and its owned GPU processes cleanly. The shutdown endpoint requires the pairing key, a loopback Host header, and no browser Origin. Foreground gateways also handle Ctrl+C. The launcher records its PID in `.runtime/gateway.pid`. Gateway startup or hardware failures stop its owned GPU processes. No transcript text is logged by the gateway.

## Private access with Tailscale

```powershell
.\scripts\serve-tailscale.ps1
# Equivalent: tailscale serve --bg http://127.0.0.1:8787
```

Six-digit pairing codes and the code-generation endpoint have been removed. After token login, the browser receives a signed device credential with no scheduled expiry. It survives closing the browser and restarting the gateway while the gateway key stays the same. Existing unexpired sessions upgrade automatically. **Forget this device**, clearing site data, or changing the gateway key requires a new token login. Private browsing may discard saved data on closure. Device credentials cannot shut down the gateway.

If Tailscale asks to enable MagicDNS/HTTPS, follow its setup link. Open the Vercel app on your phone, choose **Connect PC**, and enter the HTTPS `https://your-pc.your-tailnet.ts.net` address and gateway token once. Allow microphone and local-network browser permissions if prompted. Use **Serve**, not public Funnel, for this private deployment. No purchased domain, exit node, or router port forwarding is needed. Your tailnet policy must allow the recording device to reach the PC on HTTPS port 443.

The browser connects directly to the PC using WSS. Vercel does not need to join your tailnet. The gateway validates the exact webapp Origin and authenticates the first WebSocket message before any model operation. The shared key never appears in URL parameters. The gateway admits one recording at a time and bounds payloads, queued audio, session duration, and unauthenticated connections.

## Develop and deploy

```powershell
npm run dev
npm test
npm run build
```

For local testing, enter `http://127.0.0.1:8787` in Connection. Production accepts HTTPS/WSS Tailscale hostnames. Fonts and assets are bundled with the app.

Import [amornj/remote-wispr](https://github.com/amornj/remote-wispr) into Vercel, using the Vite preset. Build: `npm run build`; output: `dist`. No secrets or backend services are deployed to Vercel. Optionally set `VITE_GATEWAY_URL` to your public Tailscale hostname to prefill Connection. Add the exact production URL to `ALLOWED_ORIGINS` in `.env.gateway` and restart the gateway. Preview URLs require their own explicit entry; wildcard origins are deliberately unsupported.

`.vercelignore` excludes the gateway, scripts, tests, and private gateway configuration from upload. `.gitignore` excludes all environment files except examples, models are referenced outside this repository, and no GPU weights are published here.

## Verify the real GPU pipeline

With the gateway ready and the Advance checkout's speech fixtures available:

```powershell
npm run test:gpu
# Or set FIXTURE_DIR to a directory containing thai.wav and english.wav.
```

This streams both fixtures through the real gateway, tests both transcription modes and both translation directions, and checks non-empty results. Unit/integration tests separately verify authentication, exact origins, session ownership, audio bounds, cancellation, resampling continuity, and translation response validation. Microphone capture and mobile network permissions require a real browser/device check.

## Model licensing

This companion is intended for personal, non-commercial use with Advance. Bark Clean is CC BY-NC 4.0. Advance's other models and runtimes have their own licenses; see its bundled notices. No model weights or third-party runtime binaries are included in this repository. Review names, numbers, and meaning in generated text.
