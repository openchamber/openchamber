import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ChangeRow } from "../../src/ui/change-row";
import { changeRowStates } from "../../src/ui/change-row.states";
import { probe } from "../probe";

export function ChangeRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {changeRowStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ChangeRow
            testID={id}
            {...props}
            actionLabel={t(props.actionSymbol === "+" ? "gitView.changes.stageFileAria" : "gitView.changes.unstageFileAria", { path: props.file.path })}
            onAction={probe(`${id}:onAction`)}
            onViewDiff={probe(`${id}:onViewDiff`)}
            onRevert={probe(`${id}:onRevert`)}
          />
        </View>
      ))}
    </View>
  );
}
