import { computed } from "nsh";

import { approveExtension } from "@/components/sections/extensions/approveExtension";
import { useInstallFolders } from "@/components/sections/extensions/useInstallFolders";
import { canRequestNativeDirectoryAccess, requestDirectoryAccess, requestFileAccess } from "@/lib/desktop";
import { getGitIdentities, getGlobalGitIdentity } from "@/lib/gitApi";
import { guestNeedsApproval } from "@/lib/guests/capabilities";
import { installGuest, setGuestEnabled, uninstallGuest } from "@/lib/guests/install";
import { useGuestInstallRequestStore } from "@/lib/guests/install-request";
import { loadGuestCatalog } from "@/lib/guests/load-catalog";
import { openCodePluginNotice } from "@/lib/guests/opencode-plugin";
import { loadGuestServiceFailure, setGuestServiceSocketPath } from "@/lib/guests/service";
import { closeGuestTabsById } from "@/lib/guests/tabs";
import { checkGuestUpdates, updateGuest } from "@/lib/guests/updates";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ExtensionsPage } from "../../ui/extensions-page";

const installRequestTake = () => useGuestInstallRequestStore.getState().take();

export function ExtensionsPageHost(props: { testID?: string }) {
  const enterpriseMode = computed(() => useEnterpriseMode());
  const pending = select(useGuestInstallRequestStore, (state) => state.request !== null);
  const installFolders = useHook(useInstallFolders);
  return (
    <ExtensionsPage
      testID={props.testID}
      loadGuestCatalog={loadGuestCatalog}
      guestInstall={{ installGuest, setGuestEnabled, uninstallGuest }}
      guestUpdates={{ checkGuestUpdates, updateGuest }}
      guestService={{ loadGuestServiceFailure, setGuestServiceSocketPath }}
      guestNeedsApproval={guestNeedsApproval}
      closeGuestTabsById={closeGuestTabsById}
      openCodePluginNotice={openCodePluginNotice}
      approveExtension={approveExtension}
      installRequest={{ pending: pending(), take: installRequestTake }}
      gitIdentities={{ getGitIdentities, getGlobalGitIdentity }}
      enterpriseMode={enterpriseMode()}
      authenticatedAsset={(path: string) => getRuntimeUrlResolver().authenticatedAsset(path)}
      isMobileSurface={isMobileSurfaceRuntime()}
      desktopFiles={{ canRequestNativeDirectoryAccess, requestDirectoryAccess, requestFileAccess }}
      installFolders={installFolders()}
    />
  );
}
