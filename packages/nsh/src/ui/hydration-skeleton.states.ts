export const hydrationSkeletonStates = [
  { id: "waiting-bright", waiting: true, phase: "bright" },
  { id: "waiting-dim", waiting: true, phase: "dim" },
  { id: "waiting-off", waiting: false, phase: "bright" },
] as const;

export const hydrationSkeletonViewports = [
  { id: "narrow", width: 360, height: 800 },
  { id: "wide", width: 1280, height: 800 },
] as const;
