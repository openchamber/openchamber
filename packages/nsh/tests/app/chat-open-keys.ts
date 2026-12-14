export const TURNS = 12;

const START = 1_700_000_000_000;

export const turnCompleted = (turn: number): number => START + turn * 10_000;

export const LONG_TURN_STEPS = 150;

export const OPEN_CASES = {
  read: { viewed: turnCompleted(TURNS), busy: false, longLast: false },
  "unread-tall": { viewed: turnCompleted(3), busy: false, longLast: false },
  "unread-short": { viewed: turnCompleted(TURNS - 1), busy: false, longLast: false },
  "last-idle": { viewed: turnCompleted(TURNS - 1), busy: false, longLast: true },
  "last-running": { viewed: turnCompleted(TURNS - 1), busy: true, longLast: true },
} as const;

export type OpenCase = keyof typeof OPEN_CASES;
