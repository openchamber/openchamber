import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { t } from "../lib/i18n";

export type WholeFileCommentButtonProps = {
  onClick: () => void;
  active: boolean;
  className?: string;
  testID?: string;
};

export function WholeFileCommentButton(props: WholeFileCommentButtonProps) {
  return (
    <ToolbarTooltipButton
      id={props.testID ?? ""}
      label={t("inlineComment.actions.commentOnFile")}
      icon="chat-1"
      pressed={props.active}
      onSelect={() => props.onClick()}
    />
  );
}
