import { SpeechWorker, Translator } from "./advance.mjs";
import { createGateway } from "./server.mjs";

const home = process.env.ADVANCE_HOME;
if (!home) {
  console.error(
    "Run npm run setup first to configure the complete Advance folder.",
  );
  process.exit(1);
}
const speech = new SpeechWorker(home);
const translator = new Translator(
  home,
  Number(process.env.CHINDA_PORT || 18396),
);
const gateway = createGateway({
  speech,
  translator,
  token: process.env.GATEWAY_TOKEN,
  origins: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  onShutdown: () => void stop(),
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  speech.close();
  translator.close();
  await gateway.close();
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
gateway.server.on("error", (error) => {
  console.error(`Gateway could not listen: ${error.message}`);
  void stop();
  process.exitCode = 1;
});
gateway.server.listen(
  Number(process.env.GATEWAY_PORT || 8787),
  process.env.GATEWAY_HOST || "127.0.0.1",
  async () => {
    console.log(
      "Remote Wispr gateway is listening on loopback. Loading GPU models…",
    );
    try {
      await speech.load();
      console.log(`Speech ready: ${speech.gpu}. Loading ChindaMT…`);
      await translator.load();
      console.log(
        "Ready: Thai + English speech on CUDA, translation fully offloaded to Vulkan.",
      );
      console.log(
        "Use Tailscale Serve for private HTTPS access. No audio or transcript history is saved.",
      );
    } catch (error) {
      console.error(error.message);
      await stop();
      process.exitCode = 1;
    }
  },
);
