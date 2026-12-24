type CaptureGlobals = {
  navigator?: { mediaDevices?: unknown };
  AudioContext?: unknown;
};

export function installFakeCapture(): void {
  const globals = globalThis as unknown as CaptureGlobals;
  if (!globals.navigator) Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  if (!globals.navigator?.mediaDevices) {
    Object.defineProperty(globals.navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(new Error("The test does not capture audio")) },
    });
  }
  if (typeof globals.AudioContext !== "function") {
    Object.defineProperty(globalThis, "AudioContext", { configurable: true, writable: true, value: class {} });
  }
}

const node = { connect: () => undefined, disconnect: () => undefined };

class SpeakingContext {
  readonly state = "running";
  readonly sampleRate = 16000;
  readonly destination = node;
  createMediaStreamSource() { return node; }
  createGain() { return { ...node, gain: { value: 1 } }; }
  createScriptProcessor() {
    const processor: typeof node & { onaudioprocess: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null } =
      { ...node, onaudioprocess: null };
    processor.connect = () => {
      queueMicrotask(() => processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(16000).fill(0.2) } }));
    };
    return processor;
  }
  close() { return Promise.resolve(); }
}

export function installSpeakingCapture(): void {
  const stream = { getTracks: () => [], getAudioTracks: () => [] };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true, writable: true, value: { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } },
  });
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, writable: true, value: SpeakingContext });
}
