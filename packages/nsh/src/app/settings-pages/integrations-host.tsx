import { Clipboard, openUrl } from "nsh";

import * as SourceControlProviderSettings from "@/components/sections/openchamber/sourceControlProviderSettings";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { TrackerDescriptor } from "@/lib/api/types";
import { focusDesktopWindow, isDesktopShell, isVSCodeRuntime } from "@/lib/desktop";
import { guestNeedsApproval, isGuestActive } from "@/lib/guests/capabilities";
import { guestPackageIconSrc } from "@/lib/guests/icon";
import { installGuest, setGuestEnabled, uninstallGuest } from "@/lib/guests/install";
import { loadGuestCatalog } from "@/lib/guests/load-catalog";
import {
  AUTHORIZATION_POLL_MS,
  AUTHORIZATION_WATCH_MS,
  disconnectGuestOauth,
  guestAuthorizationCompleted,
  saveGuestAccessToken,
  saveGuestOauthClient,
  saveGuestSettings,
  startGuestOauth,
} from "@/lib/guests/oauth";
import { useGuestOauthStore } from "@/lib/guests/oauth-store";
import { useGuestsStore } from "@/lib/guests/store";
import { closeGuestTabsById } from "@/lib/guests/tabs";
import type { InstalledGuest } from "@/lib/guests/types";
import { updateGuest } from "@/lib/guests/updates";
import { loadNotificationChannels } from "@/lib/notifications/channels";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { GuestIntegrationHost, GuestOauthAccess } from "../../ui/guest-integrations-section";
import type { CatalogExtensionActions } from "../../ui/catalog-extensions-section";
import { IntegrationsPage } from "../../ui/integrations-page";
import type { TrackerSettingsProps } from "../../ui/tracker-settings";
import { refreshIntegrationRegistries } from "./integration-registries";

const EXTENSION_ACTIONS: CatalogExtensionActions = {
  loadCatalog: loadGuestCatalog,
  install: (gitUrl) => installGuest(gitUrl),
  update: updateGuest,
  setEnabled: setGuestEnabled,
  uninstall: uninstallGuest,
  closeTabs: closeGuestTabsById,
  needsApproval: guestNeedsApproval,
};

const GUEST_HOST: GuestIntegrationHost = {
  runtimeKey: getRuntimeKey,
  iconSrcOf: (guest: InstalledGuest) => guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset) ?? undefined,
  isDesktopShell: isDesktopShell(),
  onFocusWindow: () => void focusDesktopWindow(),
  openExternalUrl: (url) => void openUrl(url),
  copyText: async (text) => ({ ok: await Clipboard.writeText(text) !== "failed" }),
};

function guestOauth(): GuestOauthAccess {
  const byId = select(useGuestOauthStore, (state) => state.byId);
  const store = useGuestOauthStore.getState();
  return {
    status: (guestId) => byId()[guestId],
    setStatus: store.setStatus,
    refresh: store.refresh,
    saveClient: saveGuestOauthClient,
    saveToken: saveGuestAccessToken,
    saveSettings: saveGuestSettings,
    start: startGuestOauth,
    disconnect: disconnectGuestOauth,
    completed: guestAuthorizationCompleted,
    pollMs: AUTHORIZATION_POLL_MS,
    watchMs: AUTHORIZATION_WATCH_MS,
  };
}

export function IntegrationsPageHost(props: { testID?: string; isMobile: boolean; runtimeEpoch: () => number }) {
  refreshIntegrationRegistries(props.runtimeEpoch);
  const sourceControl = select(useSourceControlProviderRegistry, (state) => state.ordered);
  const trackers = select(useTrackerRegistry, (state) => state.ordered);
  const guests = select(useGuestsStore, (state) => state.guests);
  const identities = select(useSourceControlAuthStore, (state) => state.identities);
  const authEntries = select(useSourceControlAuthStore, (state) => state.entries);
  const trackerEntries = select(useTrackerAuthStore, (state) => state.entries);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const oauth = guestOauth();
  const vscode = isVSCodeRuntime();
  const trackerSettings = (descriptor: TrackerDescriptor): Omit<TrackerSettingsProps, "descriptor" | "testID"> => {
    const store = useTrackerAuthStore.getState();
    const entry = trackerEntries()[descriptor.id];
    return {
      trackerAuth: {
        entry: { status: entry?.status ?? null, isLoading: entry?.isLoading ?? false, hasChecked: entry?.hasChecked ?? false },
        current: () => useTrackerAuthStore.getState().entries[descriptor.id]?.status ?? null,
        refreshStatus: store.refreshStatus,
        setStatus: store.setStatus,
      },
      trackers: getRegisteredRuntimeAPIs()?.trackers,
      isDesktopShell: isDesktopShell(),
      onFocusWindow: () => void focusDesktopWindow(),
    };
  };
  return (
    <IntegrationsPage
      testID={props.testID}
      isMobile={props.isMobile}
      isVSCodeRuntime={vscode}
      mobileSurface={isMobileSurfaceRuntime()}
      enterpriseMode={enterpriseMode()}
      sourceControlProviders={sourceControl()}
      trackerDescriptors={trackers()}
      activeBuiltInGuests={vscode ? [] : guests().filter((guest) => guest.source === "bundled" && guest.integration && isGuestActive(guest))}
      sourceControlCard={() => ({
        identities: identities(),
        authEntryOf: (identity) => authEntries()[getSourceControlAuthKey(identity)],
        refreshInstances: (api) => void useSourceControlAuthStore.getState().refreshInstances(api),
        sourceControlProviderSettings: SourceControlProviderSettings,
      })}
      trackerSettings={trackerSettings}
      guestIntegrations={{ oauth, host: GUEST_HOST, loadGuestCatalog, loadNotificationChannels, trackerSettings }}
      extensionActions={EXTENSION_ACTIONS}
    />
  );
}
