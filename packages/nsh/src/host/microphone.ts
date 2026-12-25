import { Microphone } from "openchamber-native";

const RATE = 16_000;
const BROWSER_RATE = 48_000;

const REFUSALS = new Map([
  ["denied", ["Permission denied by system", "NotAllowedError"]],
  ["missing", ["Requested device not found", "NotFoundError"]],
]);

type NativeMicrophone = Pick<typeof Microphone, "open" | "read" | "close">;

class MicrophoneTrack {
  readonly kind = "audio";
  onended: (() => void) | null = null;
  onmute: (() => void) | null = null;
  #live = true;

  constructor(readonly native: NativeMicrophone, readonly id: number) {}

  get readyState() {
    return this.#live ? "live" : "ended";
  }

  stop() {
    if (!this.#live) return;
    this.#live = false;
    this.native.close(this.id);
  }
}

class MicrophoneStream {
  constructor(readonly track: MicrophoneTrack) {}

  getTracks() {
    return [this.track];
  }

  getAudioTracks() {
    return [this.track];
  }
}

async function openStream(native: NativeMicrophone) {
  const { id, refused } = await native.open();
  if (id == null) {
    const [message, name] = REFUSALS.get(refused ?? "") ?? ["Could not start audio source", "NotReadableError"];
    throw new DOMException(message, name);
  }
  return new MicrophoneStream(new MicrophoneTrack(native, id));
}

class CaptureNode {
  connect() {}
  disconnect() {}
}

type AudioProcess = { inputBuffer: { getChannelData: (channel: number) => Float32Array } };

class ProcessorNode extends CaptureNode {
  onaudioprocess: ((event: AudioProcess) => void) | null = null;

  constructor(readonly frames: number) {
    super();
  }
}

class SourceNode extends CaptureNode {
  #connection = 0;

  constructor(readonly stream: MicrophoneStream) {
    super();
  }

  override connect(processor?: ProcessorNode) {
    if (processor) void this.#hear(processor, ++this.#connection);
  }

  override disconnect() {
    this.#connection += 1;
  }

  async #hear(processor: ProcessorNode, connection: number) {
    const { track } = this.stream;
    while (connection === this.#connection) {
      const bytes = await track.native.read(track.id, processor.frames);
      if (!bytes) {
        if (track.readyState === "live") track.onended?.();
        return;
      }
      if (connection !== this.#connection) return;
      const samples = new Float32Array(Uint8Array.from(bytes).buffer);
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
    }
  }
}

class CaptureContext {
  readonly state = "running";
  readonly sampleRate = RATE;
  readonly destination = new CaptureNode();
  onstatechange: (() => void) | null = null;

  createMediaStreamSource(stream: MicrophoneStream) {
    return new SourceNode(stream);
  }

  createScriptProcessor(bufferSize: number) {
    return new ProcessorNode(Math.round((bufferSize * RATE) / BROWSER_RATE));
  }

  createGain() {
    return Object.assign(new CaptureNode(), { gain: { value: 1 } });
  }

  async resume() {}
  async close() {}
}

export function installCapture(native: NativeMicrophone): void {
  Object.assign(navigator, { mediaDevices: { getUserMedia: () => openStream(native) } });
  Object.defineProperty(globalThis, "AudioContext", { value: CaptureContext, writable: true, configurable: true });
}

if (Microphone.supported()) installCapture(Microphone);
