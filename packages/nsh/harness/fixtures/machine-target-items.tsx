import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { WorktreeCreateActions } from "../../src/ui/machine-target-items";
import { machineTargetItemsLocale, machineTargetItemsStates } from "../../src/ui/machine-target-items.states";
import { probe } from "../probe";

const ACTION_CLASS = "w-full cursor-pointer items-center gap-2 rounded-[7px] px-2 py-1.5 text-start text-[13.5px] leading-[20px] hover:bg-interactive-hover focus-visible:bg-interactive-hover";

export function WorktreeCreateActionsFixture() {
  void showLocale(machineTargetItemsLocale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return () => locale() === machineTargetItemsLocale && (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-surface-elevated-foreground antialiased">
      {machineTargetItemsStates.map(({ id, width, direction, custom, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }} onPress={probe(`${id}:parent`)} focusable={false}>
          <View testID={id}>
            <WorktreeCreateActions
              {...props}
              testID={id}
              className={ACTION_CLASS}
              onQuick={probe(`${id}:onQuick`)}
              onCustom={custom ? probe(`${id}:onCustom`) : undefined}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
