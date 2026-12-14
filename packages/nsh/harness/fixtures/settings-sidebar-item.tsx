import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Icon } from "../../src/ui/icon";
import { SettingsSidebarItem } from "../../src/ui/settings-sidebar-item";
import {
  settingsSidebarItemOpenState,
  settingsSidebarItemStates,
  sidebarMetadataPath,
  sidebarTitleKey,
} from "../../src/ui/settings-sidebar-item.states";
import type { SettingsSidebarItemState } from "../../src/ui/settings-sidebar-item.states";
import { probe } from "../probe";

function Row({ state }: { state: SettingsSidebarItemState }) {
  const selected = signal(state.selected ?? false);
  const select = probe(`${state.id}:select`);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction ?? "ltr" }}>
      <SettingsSidebarItem
        testID={state.id}
        title={state.title ?? t(state.titleKey ?? sidebarTitleKey)}
        metadata={state.metadata ? t("settings.projects.team.description.ok", { path: sidebarMetadataPath }) : undefined}
        icon={state.icon ? <Icon name="folder" class="size-4" /> : undefined}
        selected={selected()}
        onSelect={() => {
          select();
          selected.set(true);
        }}
        pointerFine={!state.touch}
        defaultActionsOpen={state.open}
        actions={state.actions?.map((action, index) => ({
          label: t(action.labelKey),
          icon: action.icon,
          destructive: action.destructive,
          onClick: probe(`${state.id}:action:${index}`),
        }))}
      />
    </View>
  );
}

function Fixture({ rows }: { rows: readonly SettingsSidebarItemState[] }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale("de").then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start h-[380px] w-[768px] items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? rows.map((state) => <Row state={state} />) : null}
    </View>
  );
}

export function SettingsSidebarItemFixture() {
  return <Fixture rows={settingsSidebarItemStates} />;
}

export function SettingsSidebarItemOpenFixture() {
  return <Fixture rows={[settingsSidebarItemOpenState]} />;
}
