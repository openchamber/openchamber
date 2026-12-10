import type { JSX } from "nsh";

import { ClockPaused } from "./clock";

export function PauseClock(props: { paused: boolean; children?: JSX.Element }) {
  const parentPaused = ClockPaused();
  return <ClockPaused.Provider value={parentPaused || props.paused}>{props.children}</ClockPaused.Provider>;
}
