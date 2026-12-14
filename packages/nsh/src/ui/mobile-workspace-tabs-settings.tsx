import { computed } from "nsh";

import { phoneGuestPanelModes } from "@/lib/guests/phone";
import { useGuestsStore } from "@/lib/guests/store";
import { orderMobileWorkspaceTabs, shownMobileWorkspaceTabs, type BuiltInMobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";
import { isPluginContextPanelMode, pluginIdFromMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";
import { useUIStore } from "@/stores/useUIStore";

import { t, type I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { SettingsSection } from "./settings-section";
import { SettingsSortableVisibilityList } from "./settings-sortable-visibility-list";

export type MobileWorkspaceTabsSettingsProps = {
  extensions?: readonly PluginContextPanelMode[];
  testID?: string;
};

const TAB_LABEL_KEYS = {
  status: "chat.workStatus.ariaLabel",
  changes: "mobile.menu.git",
  files: "mobile.menu.files",
  terminal: "mobile.menu.terminal",
  notes: "contextRail.surface.notes",
  preview: "contextPanel.mode.browser",
} satisfies Record<BuiltInMobileWorkspaceTab, I18nKey>;

export function MobileWorkspaceTabsSettings(props: MobileWorkspaceTabsSettingsProps) {
  const order = select(useUIStore, (state) => state.mobileWorkspaceTabOrder);
  const hidden = select(useUIStore, (state) => state.mobileWorkspaceHiddenTabs);
  const guests = select(useGuestsStore, (state) => state.guests);
  const extensions = () => props.extensions ?? phoneGuestPanelModes(guests());
  const items = computed(() => {
    const shown = shownMobileWorkspaceTabs(order(), hidden(), extensions());
    return orderMobileWorkspaceTabs(order(), extensions()).map((id) => {
      const visible = shown.includes(id);
      return {
        id,
        label: isPluginContextPanelMode(id)
          ? guests().find((guest) => guest.id === pluginIdFromMode(id))?.name ?? pluginIdFromMode(id)
          : t(TAB_LABEL_KEYS[id]),
        visible,
        locked: visible && shown.length === 1,
      };
    });
  });

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.layout.general.mobileTabs.title")}
      info={t("settings.layout.general.mobileTabs.info")}
      settingsItem="layout.mobile-workspace-tabs"
    >
      <SettingsSortableVisibilityList
        testID={props.testID && `${props.testID}-list`}
        items={items()}
        onVisibleChange={(id: string, visible: boolean) => {
          const tab = items().find((item) => item.id === id)?.id;
          if (tab) useUIStore.getState().setMobileWorkspaceTabVisible(tab, visible, extensions());
        }}
        onReorder={(ids: string[]) => useUIStore.getState().setMobileWorkspaceTabOrder(ids)}
        settingsItemPrefix="layout.mobile-workspace-tabs."
        dragInstructions={t("settings.layout.general.mobileTabs.dragInstructions")}
      />
    </SettingsSection>
  );
}
