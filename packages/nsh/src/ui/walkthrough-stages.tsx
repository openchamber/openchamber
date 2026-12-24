import { Text, View } from "nsh";

import type { WalkthroughStageProgress } from "@/components/views/walkthrough/useWalkthroughStageProgress";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { Spinner } from "./spinner";

export type WalkthroughStagesProps = {
  progress: WalkthroughStageProgress;
  testID?: string;
};

const STAGES = [
  "walkthrough.stage.collecting",
  "walkthrough.stage.asking",
  "walkthrough.stage.assembling",
] as const;

export function WalkthroughStages(props: WalkthroughStagesProps) {
  return (
    <View testID={props.testID} role="list" class="gap-2 text-start">
      {STAGES.map((label, index) => {
        const done = () => index < props.progress.completedCount;
        const active = () => props.progress.activeIndex === index;
        const id = (part?: string) => props.testID === undefined
          ? undefined
          : `${props.testID}-${index}${part ? `-${part}` : ""}`;
        const textColor = () => {
          if (active()) return "text-foreground";
          return done() ? "text-muted-foreground" : "text-muted-foreground/60";
        };

        return (
          <View testID={id()} role="group" class="flex-row items-center gap-2">
            <View accessibilityElementsHidden class="size-4 shrink-0 items-center justify-center">
              {done() ? (
                <Icon testID={id("done")} name="check" class="size-3.5 text-status-success" />
              ) : active() ? (
                <Spinner testID={id("active")} class="size-3.5 text-status-info" />
              ) : (
                <View testID={id("pending")} class="size-1.5 rounded-full bg-surface-muted" />
              )}
            </View>
            <Text class={`min-w-0 shrink text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] antialiased ${textColor()}`}>
              {t(label)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
