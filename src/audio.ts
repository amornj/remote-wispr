export type Microphone = { stop: () => Promise<void>; abort: () => void };
export async function captureAudio(
  onAudio: (bytes: ArrayBuffer) => void,
  onLevel: (level: number) => void,
  onInterrupted: () => void,
): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error("Microphone access needs HTTPS and a supported browser.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const context = new AudioContext();
  let node: AudioWorkletNode | undefined;
  let stopping = false;
  const cleanup = () => {
    stopping = true;
    node?.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    void context.close();
  };
  try {
    await context.audioWorklet.addModule("/audio/recorder.worklet.js");
    node = new AudioWorkletNode(context, "wispr-recorder");
    node.onprocessorerror = () => {
      if (!stopping) onInterrupted();
    };
    let resolveFlush: (() => void) | undefined;
    node.port.onmessage = ({ data }) => {
      if (data.type === "audio") onAudio(data.bytes);
      if (data.type === "level") onLevel(data.level);
      if (data.type === "flushed") resolveFlush?.();
    };
    const source = context.createMediaStreamSource(stream);
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(context.destination);
    for (const track of stream.getTracks())
      track.onended = () => {
        if (!stopping) onInterrupted();
      };
    context.onstatechange = () => {
      if (!stopping && context.state === "suspended") onInterrupted();
    };
    await context.resume();
    return {
      abort: cleanup,
      stop: async () => {
        stopping = true;
        try {
          await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(
              () =>
                reject(
                  new Error(
                    "Microphone stopped unexpectedly. Please record again.",
                  ),
                ),
              2000,
            );
            resolveFlush = () => {
              window.clearTimeout(timeout);
              resolve();
            };
            node!.port.postMessage("stop");
          });
        } finally {
          cleanup();
        }
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
