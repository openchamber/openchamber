import { Text, View } from "nsh";

import { LANE_STATUS_LABEL_KEYS } from "@/lib/multirun/laneStatus";
import type { LaneStatus } from "@/lib/multirun/laneStatus";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

export type LaneStatusIconProps = {
  status: LaneStatus;
  className?: string;
  testID?: string;
};

const STATUS_ICON = {
  permission: { name: "shield", color: "text-status-warning" },
  question: { name: "question", color: "text-status-warning" },
  working: { name: null, color: "text-status-info" },
  failed: { name: "error-warning", color: "text-status-error" },
  stopped: { name: "stop", color: "text-muted-foreground" },
  notStarted: { name: "time", color: "text-muted-foreground" },
  noReply: { name: "alert", color: "text-status-warning" },
  finished: { name: "checkbox-circle", color: "text-muted-foreground" },
} satisfies Record<LaneStatus, { name: IconName | null; color: string }>;

export function LaneStatusIcon(props: LaneStatusIconProps) {
  const glyph = () => STATUS_ICON[props.status];
  const label = () => t(LANE_STATUS_LABEL_KEYS[props.status]);
  const classes = () => cx("size-3.5", glyph().color, props.className);
  const glyphID = () => props.testID ? `${props.testID}-glyph` : undefined;

  return (
    <View
      testID={props.testID}
      class="self-start flex-row shrink-0"
      accessibilityLabel={glyph().name === null ? undefined : label()}
      tooltip={
        <TooltipContent delay={500}>
          <Text style={{ writingDirection: direction() }}>{label()}</Text>
        </TooltipContent>
      }
    >
      {(() => {
        const name = glyph().name;
        return name === null
          ? <Spinner testID={glyphID()} class={classes()} accessibilityLabel={label()} />
          : <Icon testID={glyphID()} name={name} class={classes()} />;
      })()}
    </View>
  );
}
