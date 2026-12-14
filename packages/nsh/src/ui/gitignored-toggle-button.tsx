import { signal } from "nsh";

import { t } from "../lib/i18n";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";

export type GitignoredToggleButtonProps = {
  className?: string;
  iconClassName?: string;
  showGitignored?: boolean;
  onShowGitignoredChange?: (showGitignored: boolean) => void;
  testID?: string;
};

export function GitignoredToggleButton(props: GitignoredToggleButtonProps) {
  const localShowGitignored = signal(false);
  const showGitignored = () => props.showGitignored ?? localShowGitignored();

  return (
    <ToolbarTooltipButton
      id={props.testID ?? "gitignored-toggle-button"}
      label={t("filesView.tree.actions.showGitignored")}
      icon="file-forbid"
      pressed={showGitignored()}
      iconClass={props.iconClassName}
      onSelect={() => {
        const next = !showGitignored();
        if (props.showGitignored === undefined) localShowGitignored.set(next);
        props.onShowGitignoredChange?.(next);
      }}
    />
  );
}
