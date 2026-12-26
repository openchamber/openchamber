import type { ViewRef } from "nsh";

let hold: ((view: ViewRef) => (() => void) | undefined) | undefined;

export function defineHintHold(run: typeof hold): void {
  hold = run;
}

export const holdHint = (view: ViewRef): (() => void) | undefined => hold?.(view);
