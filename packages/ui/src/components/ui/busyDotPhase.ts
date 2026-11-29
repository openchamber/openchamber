const PHASES = [
  [true, false, false],
  [true, true, false],
  [true, true, true],
  [false, true, true],
  [false, false, true],
] as const;

export const BUSY_DOT_PHASE_COUNT = PHASES.length;
export const busyDotPhase = (step: number) => PHASES[step % BUSY_DOT_PHASE_COUNT];
