type CaptureGlobals = {
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
};

export function isDictationCaptureSupported(): boolean {
  const globals = globalThis as unknown as CaptureGlobals;
  if (typeof globals.navigator?.mediaDevices?.getUserMedia !== "function") return false;
  return typeof (globals.AudioContext ?? globals.webkitAudioContext) === "function";
}
