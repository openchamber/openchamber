import { inputModality, signal, Text, View, windowSize } from "nsh";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

type FileReviewedButtonProps = {
  reviewed: boolean;
  onToggle: () => void;
  compact?: boolean;
  rowTooltip?: boolean;
  className?: string;
  shortcut?: string;
  testID?: string;
};

export function FileReviewedButton(props: FileReviewedButtonProps) {
  const label = () => t(props.reviewed ? "diffView.actions.unmarkReviewed" : "diffView.actions.markReviewed");
  const keyboardHint = signal<boolean | undefined>(undefined);
  return (
    <View
      onFocusIn={() => {
        if (inputModality() === "keyboard") keyboardHint.set(true);
      }}
      onFocusOut={() => keyboardHint.set(undefined)}
      onMouseEnter={() => {
        if (keyboardHint() === false) keyboardHint.set(undefined);
      }}
      onKeyDown={({ key }) => {
        if (key === "Escape") keyboardHint.set(false);
      }}
    >
      <Tooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        open={keyboardHint()}
        side="top"
        sideOffset={6}
        content={
          props.rowTooltip || props.reviewed || !props.shortcut
            ? <Text>{label()}</Text>
            : <TooltipLabelWithShortcut label={label()} shortcut={props.shortcut} />
        }
      >
        <Button
          testID={props.testID}
          variant="ghost"
          size="xs"
          accessibilityLabel={label()}
          pressed={props.reviewed}
          class={cx(
            props.compact ? "w-6 px-0" : "gap-1 px-1.5",
            props.reviewed
              ? "text-status-success hover:bg-transparent hover:text-status-success"
              : "text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:text-foreground",
            props.className,
          )}
          onPress={() => {
            if (keyboardHint()) keyboardHint.set(false);
            props.onToggle();
          }}
        >
          <Icon name={props.reviewed ? "checkbox-circle" : "checkbox-blank-circle"} class="size-3.5 pointer-events-none" />
          {!props.compact && windowSize().width >= 640 ? <Text>{t("diffView.reviewed.label")}</Text> : null}
        </Button>
      </Tooltip>
    </View>
  );
}
