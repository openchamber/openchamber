import { signal, Text } from "nsh";

import { REWIND_MODES } from "@/components/chat/message/rewindModes";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { takesTooltipPress } from "./tooltip-hold";

export function RewindMenu(props: {
  triggerClass: string;
  iconClass: string;
  onOpenChange: (open: boolean) => void;
  onRevert: (files: boolean) => void;
  rowHint?: boolean;
  testID?: string;
}) {
  const open = signal(false);
  return (
    <DropdownMenu
      align="end"
      testID={props.testID && `${props.testID}-menu`}
      open={open()}
      onOpenChange={(next) => {
        if (next && props.rowHint && takesTooltipPress()) return;
        open.set(next);
        props.onOpenChange(next);
      }}
      trigger={(
        <Button
          closeOnLift={props.rowHint}
          tooltip={rowTooltip(<Text>{t("chat.messageBody.actions.revert")}</Text>)}
          testID={props.testID}
          variant="ghost"
          size="icon"
          class={props.triggerClass}
          accessibilityLabel={t("chat.messageBody.actions.revertAria")}
        >
          <Icon name="arrow-go-back" class={props.iconClass} />
        </Button>
      )}
    >
      {REWIND_MODES.map(({ label, files }) => (
        <DropdownMenuItem testID={props.testID && `${props.testID}-${files ? "files" : "conversation"}`}
          icon="arrow-go-back" label={t(label)} onSelect={() => props.onRevert(files)} />
      ))}
    </DropdownMenu>
  );
}
