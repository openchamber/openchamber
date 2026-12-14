import { Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { t } from "../../src/lib/i18n";
import { SettingsSidebarLayout } from "../../src/ui/settings-sidebar-layout";
import { lastRow, middleRow, settingsSidebarLayoutStates } from "../../src/ui/settings-sidebar-layout.states";
import { probe } from "../probe";

function SidebarFrame({ state }: { state: (typeof settingsSidebarLayoutStates)[number] }) {
  const { id, width, height, direction, props, rowCount, label, initialRow, slots } = state;
  const rows: ViewRef[] = [];
  let initialReveal = false;
  const jump = (row: number, slot: string) => {
    probe(`${id}-${slot}`)();
    rows[row]?.reveal({ vertical: "start", animated: false });
  };
  const control = (slot: string, label: string, row: number, disabled = false) => (
    <View
      testID={`${id}-${slot}`}
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      class="h-8 shrink-0 items-center justify-center bg-muted/30 hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-50"
      onPress={() => jump(row, slot)}
    >
      <Text class="text-[13.5px] leading-[20px]">{label}</Text>
    </View>
  );
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <SettingsSidebarLayout
        {...props}
        testID={id}
        header={slots === "controls" ? control("next", t("chat.questionCard.next"), middleRow) : undefined}
        footer={slots ? control("end", t("chat.scrollToBottom.aria"), lastRow, slots === "disabled") : undefined}
      >
        {Array.from({ length: rowCount }, (_, row) => (
          <View
            testID={`${id}-row-${row}`}
            ref={(view) => { rows[row] = view; }}
            onLayout={row === initialRow ? () => {
              if (initialReveal) return;
              initialReveal = true;
              rows[row]?.reveal({ vertical: "start", animated: false });
            } : undefined}
            class="min-h-[26px] shrink-0 justify-center rounded-md bg-muted/30 px-2"
          >
            {!slots && (
              <Text class="text-start text-[13.5px] leading-[20px]">
                {label ?? (row === 0 ? t("settings.page.projects.title") : t("settings.page.appearance.title"))}
              </Text>
            )}
          </View>
        ))}
      </SettingsSidebarLayout>
    </View>
  );
}

export function SettingsSidebarLayoutFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {[settingsSidebarLayoutStates.slice(0, 5), settingsSidebarLayoutStates.slice(5)].map((states) => (
        <View class="flex-row gap-3">
          {states.map((state) => <SidebarFrame state={state} />)}
        </View>
      ))}
    </View>
  );
}
