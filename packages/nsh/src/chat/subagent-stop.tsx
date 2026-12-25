import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";
import { rowTooltip } from "../ui/row-tooltip";
import { TooltipView } from "../ui/tooltip-hold";

export function SubagentStop(props: { onStop: () => void; testID?: string }) {
  return (
    <TooltipView closeOnLift class="-my-0.5 shrink-0" tooltip={rowTooltip(<Text>{t("chat.toolPart.subagent.stop")}</Text>)}>
      <Button testID={props.testID} variant="ghost" size="xs" accessibilityLabel={t("chat.toolPart.subagent.stop")}
        onPress={props.onStop} class="flex-row text-status-error hover:text-status-error">
        <Icon name="stop" class="size-3" /><Text>{t("chat.toolPart.background.stopLabel")}</Text>
      </Button>
    </TooltipView>
  );
}
