import { reduceMotion, View } from "nsh";

import { prChecksDotColor } from "@/components/chat/work-status/prChecks";
import type { PrChecks } from "@/components/chat/work-status/prChecks";
import { cx } from "./class-names";
import { waitingBlink } from "./clock";
import { WorkStatusValue } from "./work-status-primitives";

export type PrChecksValueProps = {
  checks: PrChecks;
  testID?: string;
};

const dotClass = (color: string) => {
  const token = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  return token ? `bg-${token}` : "";
};

export function PrChecksValue(props: PrChecksValueProps) {
  const blink = waitingBlink(() => props.checks.pending > 0);
  return (
    <>
      <View
        testID={props.testID ? `${props.testID}-dot` : undefined}
        accessibilityElementsHidden
        class={cx("size-1.5 shrink-0 rounded-full", dotClass(prChecksDotColor(props.checks)), blink() && !reduceMotion() ? "opacity-40" : null)}
      />
      <WorkStatusValue testID={props.testID ? `${props.testID}-value` : undefined}>{`${props.checks.success}/${props.checks.total}`}</WorkStatusValue>
    </>
  );
}
