import { untracked } from "nsh";

import { useBrowserProviderSync } from "@/hooks/useBrowserProviderSync";
import { useGuestCatalogSync } from "@/hooks/useGuestCatalogSync";
import { useGuestMarksSync } from "@/hooks/useGuestMarksSync";
import { useIntegrationCatalogPrefetch } from "@/hooks/useIntegrationCatalogPrefetch";
import { useLimitFailoverNotices } from "@/hooks/useLimitFailoverNotices";
import { usePushVisibilityBeacon } from "@/hooks/usePushVisibilityBeacon";
import { useQuotaProviderSync } from "@/hooks/useQuotaProviderSync";
import { useRelayLimitToast } from "@/hooks/useRelayLimitToast";
import { useConfigStore } from "@/stores/useConfigStore";

import { useHook } from "../state/hooks/use-hook";

export type AppSyncsKind = "app" | "phone" | "panel";

export function startAppSyncs(kind: AppSyncsKind, runtimeEpoch: () => number): void {
  untracked(() => {
    useHook(useQuotaProviderSync);
    useHook(useGuestCatalogSync);
    useHook(useGuestMarksSync);
    useHook(() => usePushVisibilityBeacon());
    if (kind === "panel") return;
    useHook(useBrowserProviderSync);
    if (kind === "phone") return;
    useHook(useLimitFailoverNotices);
    useHook(useRelayLimitToast);
    useHook(() => useIntegrationCatalogPrefetch(useConfigStore((state) => state.isInitialized && state.isConnected), runtimeEpoch()));
  });
}
