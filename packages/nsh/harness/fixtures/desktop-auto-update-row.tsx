import { signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { DesktopAutoUpdateRow } from "../../src/ui/desktop-auto-update-row";
import {
  desktopAutoUpdateRowErrorID,
  desktopAutoUpdateRowLocale,
  desktopAutoUpdateRowStates,
} from "../../src/ui/desktop-auto-update-row.states";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

export function DesktopAutoUpdateRowFixture() {
  void showLocale(desktopAutoUpdateRowLocale);
  const toaster = toasterOf();
  const errorTestIDs = () => {
    const newest = toaster.shown().at(-1);
    return newest ? { [newest.id]: desktopAutoUpdateRowErrorID } : undefined;
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {desktopAutoUpdateRowStates.map(({ id, width, direction, props, saveFails }) => {
        const autoUpdate = signal(props.autoUpdate);
        const update = async (next: boolean) => {
          probe(`${id}:update:${next}`)();
          const previous = autoUpdate();
          autoUpdate.set(next);
          await Promise.resolve();
          if (!saveFails) return true;
          autoUpdate.set(previous);
          return false;
        };
        return (
          <View testID={`${id}-frame`} class="@container" style={{ width, direction }}>
            <DesktopAutoUpdateRow
              testID={id}
              enabled={props.enabled}
              autoUpdate={autoUpdate()}
              update={update}
              onEnabled={probe(`${id}:onEnabled`)}
            />
          </View>
        );
      })}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={errorTestIDs()} />
    </View>
  );
}
