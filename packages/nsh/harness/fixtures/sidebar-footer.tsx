import { host, platform, signal, Text, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SidebarFooter } from "../../src/ui/sidebar-footer";
import {
  sidebarFooterContexts,
  sidebarFooterContextStates,
  sidebarFooterStates,
} from "../../src/ui/sidebar-footer.states";
import type { SidebarFooterContext, SidebarFooterState } from "../../src/ui/sidebar-footer.states";
import { probe } from "../probe";

const longShortcut = {
  macos: "⌃ + Super + ⇧ + ⌥",
  windows: "Ctrl + Win + Shift + Alt",
  other: "Ctrl + Super + Shift + Alt",
}[platform.os === "macos" || platform.os === "windows" ? platform.os : "other"];

export function SidebarFooterFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const mode = signal<SidebarFooterContext | null>(null);
  const states = (): readonly SidebarFooterState[] => {
    const current = mode();
    return current ? [sidebarFooterContextStates[current]] : sidebarFooterStates;
  };

  async function select(next: SidebarFooterContext) {
    if (await showLocale(next === "translated" ? "ar" : "en")) mode.set(next);
  }

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-20 pb-4 pt-14 text-foreground">
      {states().map(({ id, width, direction, props }) => {
        const desktopInstanceMenuProps = { isDesktopShell: mode() === "desktop", testID: `${id}-instance` };
        return (
          <View testID={`${id}-frame`} style={{ width, direction }} class="items-stretch">
            <SidebarFooter
              {...props}
              testID={id}
              isDesktopRemote={mode() === "remote"}
              desktopInstanceMenuProps={desktopInstanceMenuProps}
              settingsShortcut={mode() === "unassigned" ? "" : mode() === "translated" ? `${longShortcut} + K, ${longShortcut} + J` : undefined}
              onOpenSettings={probe(`${id}:onOpenSettings`)}
              onOpenUpdate={probe(`${id}:onOpenUpdate`)}
            />
          </View>
        );
      })}
      <View class="flex-row gap-1">
        {sidebarFooterContexts.map((next) => (
          <View
            testID={`sidebar-footer-select-${next}`}
            role="button"
            accessibilityLabel={next}
            class="h-6 bg-interactive-hover px-2 justify-center"
            onPress={() => void select(next)}
          >
            <Text class="text-[13px] leading-5">{next}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
