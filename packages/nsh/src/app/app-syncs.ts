import { cleanup, untracked } from "nsh";

import { useBrowserProviderSync } from "@/hooks/useBrowserProviderSync";
import { useGuestCatalogSync } from "@/hooks/useGuestCatalogSync";
import { useGuestMarksSync } from "@/hooks/useGuestMarksSync";
import { useGuestUpdateNotice } from "@/hooks/useGuestUpdateNotice";
import { useIntegrationCatalogPrefetch } from "@/hooks/useIntegrationCatalogPrefetch";
import { useLimitFailoverNotices } from "@/hooks/useLimitFailoverNotices";
import { useMergedWorktreeCleanup } from "@/hooks/useMergedWorktreeCleanup";
import { usePushVisibilityBeacon } from "@/hooks/usePushVisibilityBeacon";
import { useQuotaProviderSync } from "@/hooks/useQuotaProviderSync";
import { useRelayLimitToast } from "@/hooks/useRelayLimitToast";
import { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";
import { useConfigStore } from "@/stores/useConfigStore";

import { onPageInput } from "../host/page";
import { useHook } from "../state/hooks/use-hook";
import { settingsLoaded } from "../state/settings-bridge";
import { status } from "../sources/desktop-data";
import { appIsQuitting, reportLockedScreen } from "./desktop-lock";
import { releaseLeftFolders } from "./folder-release";

export type AppSyncsKind = "app" | "phone" | "panel";

export function startAppSyncs(kind: AppSyncsKind, runtimeEpoch: () => number): void {
  untracked(() => {
    useHook(useQuotaProviderSync);
    useHook(useGuestCatalogSync);
    useHook(useGuestMarksSync);
    const quitting = appIsQuitting();
    useHook(() => usePushVisibilityBeacon({ enabled: !quitting() }));
    reportLockedScreen();
    if (kind === "panel") return;
    releaseLeftFolders(() => status().project, runtimeEpoch);
    useHook(useBrowserProviderSync);
    useHook(() => useSessionAutoCleanup({ enabled: useConfigStore((state) => state.isInitialized) && settingsLoaded() }));
    cleanup(onPageInput(() => window.dispatchEvent(new Event("visibilitychange"))));
    if (kind === "phone") return;
    useHook(() => useMergedWorktreeCleanup({ enabled: useConfigStore((state) => state.isInitialized) && settingsLoaded() }));
    useHook(useGuestUpdateNotice);
    useHook(useLimitFailoverNotices);
    useHook(useRelayLimitToast);
    useHook(() => useIntegrationCatalogPrefetch(useConfigStore((state) => state.isInitialized && state.isConnected), runtimeEpoch()));
  });
}
