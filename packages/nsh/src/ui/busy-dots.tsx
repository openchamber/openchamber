import { Text } from "nsh";

import { clockStep } from "./clock";

const PHASES = [
  [true, false, false],
  [true, true, false],
  [true, true, true],
  [false, true, true],
  [false, false, true],
] as const;

export const BUSY_DOT_PHASE_COUNT = PHASES.length;
export const busyDotPhase = (step: number) => PHASES[step % BUSY_DOT_PHASE_COUNT];

export type BusyDotsProps = {
  class?: string;
  testID?: string;
};

export function BusyDots(props: BusyDotsProps) {
  const second = clockStep(() => true, "second");
  const phase = () => second() % BUSY_DOT_PHASE_COUNT;
  const shown = (dot: number) => busyDotPhase(phase())[dot];
  return (
    <Text testID={props.testID} accessibilityElementsHidden class={props.class}>
      {"\u00a0"}
      {[0, 1, 2].map((dot) => (
        <Text testID={props.testID ? `${props.testID}-${dot}` : undefined} class={shown(dot) ? "" : "text-transparent"}>
          .
        </Text>
      ))}
    </Text>
  );
}
