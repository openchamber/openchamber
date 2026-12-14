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
