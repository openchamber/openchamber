import { View } from "nsh";

import { t } from "../lib/i18n";
import { ToolbarButton } from "./action-toolbar/action-toolbar";
import { Tooltip } from "./tooltip";

export type DiffViewMode = "side-by-side" | "unified";

export type DiffViewToggleProps = {
  mode: DiffViewMode;
  onModeChange: (mode: DiffViewMode) => void;
  className?: string;
  iconClassName?: string;
  testID?: string;
};

export function DiffViewToggle(props: DiffViewToggleProps) {
  const label = () => t("diffView.layout.sideBySide");
  return (
    <Tooltip
      side="bottom"
      sideOffset={6}
      triggerClass="self-start flex-row"
      triggerTestID={props.testID ? `${props.testID}-trigger` : undefined}
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      content={label()}
    >
      <View class={props.className}>
        <ToolbarButton
          id={props.testID ?? "diff-view-toggle"}
          label={label()}
          icon="layout-column"
          pressed={props.mode === "side-by-side"}
          iconClass={props.iconClassName}
          onSelect={() => props.onModeChange(props.mode === "side-by-side" ? "unified" : "side-by-side")}
        />
      </View>
    </Tooltip>
  );
}
