import { computed, platform, Text, View } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { isExtensionTrackerId } from "@/lib/trackers/extension";
import type { TrackerDescriptor } from "@/lib/trackers/types";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { CatalogExtensionsSection } from "./catalog-extensions-section";
import type { CatalogExtensionsSectionProps } from "./catalog-extensions-section";
import { GuestIntegrationCard, GuestIntegrationsSection } from "./guest-integrations-section";
import type { GuestIntegrationsSectionProps } from "./guest-integrations-section";
import { Icon } from "./icon";
import { settingsAnchor } from "./settings-anchors";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsSection } from "./settings-section";
import { SourceControlProviderCard } from "./source-control-provider-card";
import type { SourceControlProviderCardProps } from "./source-control-provider-card";
import { Tooltip } from "./tooltip";
import { TrackerSettings } from "./tracker-settings";
import type { TrackerSettingsProps } from "./tracker-settings";

export type IntegrationsPageProps = {
  sourceControlProviders?: readonly SourceControlProviderDescriptor[];
  trackerDescriptors?: readonly TrackerDescriptor[];
  activeBuiltInGuests?: readonly InstalledGuest[];
  enterpriseMode?: boolean;
  isMobile?: boolean;
  mobileSurface?: boolean;
  isVSCodeRuntime?: boolean;
  trackersAvailable?: boolean;
  sourceControlCard?: (descriptor: SourceControlProviderDescriptor) => Omit<SourceControlProviderCardProps, "descriptor" | "testID">;
  trackerSettings?: (descriptor: TrackerDescriptor) => Omit<TrackerSettingsProps, "descriptor" | "testID">;
  guestIntegrations?: Omit<GuestIntegrationsSectionProps, "isVSCodeRuntime" | "trackerDescriptors" | "testID">;
  extensionActions?: CatalogExtensionsSectionProps["extensionActions"];
  testID?: string;
};

export function IntegrationsPage(props: IntegrationsPageProps) {
  const runtimeKey = select(useGuestsStore, (state) => state.runtimeKey);
  const api = () => getRegisteredRuntimeAPIs();
  const isVSCode = () => props.isVSCodeRuntime ?? (api()?.runtime.isVSCode === true);
  const mobile = () => props.isMobile ?? (platform.idiom === "phone");
  const mobileSurface = () => props.mobileSurface ?? (platform.os === "ios" || platform.os === "android" || mobile());
  const canBrowseCatalog = () => !props.enterpriseMode && !mobile() && !isVSCode() && !mobileSurface();
  const sourceControl = () => isVSCode() ? [] : props.sourceControlProviders ?? [];
  const trackers = computed(() => {
    const available = props.trackersAvailable ?? Boolean(api()?.trackers);
    return available ? (props.trackerDescriptors ?? []).filter((descriptor) => !isExtensionTrackerId(descriptor.id)) : [];
  });
  const builtInGuests = () => isVSCode() ? [] : props.activeBuiltInGuests ?? [];
  const hasBuiltIn = () => sourceControl().length > 0 || trackers().length > 0 || builtInGuests().length > 0;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const browseAnchor = settingsAnchor(() => "integrations.browse");
  const openCatalog = () => {
    if (!canBrowseCatalog()) return;
    const ui = useUIStore.getState();
    ui.setSettingsDialogOpen(false);
    ui.setIntegrationsCatalogOpen(true);
  };

  return (
    <View testID={props.testID} class="min-h-0 flex-1">
      <SettingsPageLayout
        title={t("settings.page.integrations.title")}
        namedBySidebar
        showSaveStatus
        headerEnd={canBrowseCatalog() ? (
          <Tooltip content={<Text>{t("settings.integrations.browse.hint")}</Text>}>
            <Button ref={browseAnchor.ref} testID={part("browse")} variant="outline" size="sm" class={`h-9 shrink-0 gap-1.5 ${browseAnchor.highlightClass() ?? ""}`} onPress={openCatalog} accessibilityLabel={t("settings.integrations.browse.label")}>
              <Icon name="apps-2-add" class="size-4" />
              <Text>{t("settings.integrations.browse.label")}</Text>
            </Button>
          </Tooltip>
        ) : undefined}
      >
        <If when={hasBuiltIn()}>
          <SettingsSection
            testID={part("first-party")}
            title={t("settings.integrations.firstParty.title")}
            info={t("settings.integrations.firstParty.info")}
            settingsItem="integrations.first-party"
            contentClass="space-y-3"
          >
            <Each of={sourceControl()} key={(descriptor) => descriptor.id}>{(descriptor) => (
              <SourceControlProviderCard {...props.sourceControlCard?.(descriptor())} testID={part(`source-${descriptor().id}`)} descriptor={descriptor()} />
            )}</Each>
            <Each of={trackers()} key={(descriptor) => descriptor.id}>{(descriptor) => (
              <TrackerSettings {...props.trackerSettings?.(descriptor())} testID={part(`tracker-${descriptor().id}`)} descriptor={descriptor()} />
            )}</Each>
            <Each of={builtInGuests()} key={(guest) => `${runtimeKey()}:${guest.id}`}>{(guest) => (
              <GuestIntegrationCard
                guest={guest()}
                host={props.guestIntegrations?.host}
                oauth={props.guestIntegrations?.oauth}
                testID={part(`guest-${guest().id}`)}
              />
            )}</Each>
          </SettingsSection>
        </If>
        <CatalogExtensionsSection testID={part("catalog")} extensionActions={props.extensionActions} mobileSurface={mobileSurface()} />
        <GuestIntegrationsSection
          {...props.guestIntegrations}
          testID={part("guests")}
          isVSCodeRuntime={isVSCode()}
          trackerDescriptors={() => props.trackerDescriptors ?? []}
        />
      </SettingsPageLayout>
    </View>
  );
}
