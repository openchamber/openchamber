import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";
import { rowTooltip } from "../ui/row-tooltip";
import { TooltipView } from "../ui/tooltip-hold";

export function CallStop(props: { label: string; onStop: () => void; testID?: string }) {
  return (
    <TooltipView closeOnLift class="-my-0.5 shrink-0" tooltip={rowTooltip(<Text>{props.label}</Text>)}>
      <Button testID={props.testID} variant="ghost" size="xs" accessibilityLabel={props.label}
        onPress={props.onStop} class="flex-row text-status-error hover:text-status-error max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]">
        <Icon name="stop" class="size-3" /><Text>{t("chat.toolPart.background.stopLabel")}</Text>
      </Button>
    </TooltipView>
  );
}
