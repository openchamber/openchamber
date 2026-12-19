import { approveExtension } from "@/components/sections/extensions/approveExtension";
import { useInstallFolders } from "@/components/sections/extensions/useInstallFolders";
import { canRequestNativeDirectoryAccess, requestDirectoryAccess, requestFileAccess } from "@/lib/desktop";
import { getGitIdentities, getGlobalGitIdentity } from "@/lib/gitApi";
import { guestNeedsApproval } from "@/lib/guests/capabilities";
import { installGuest, setGuestEnabled, setGuestFolders, uninstallGuest, uploadGuestZip } from "@/lib/guests/install";
import { useGuestInstallRequestStore } from "@/lib/guests/install-request";
import { loadGuestCatalog, reloadGuestCatalog } from "@/lib/guests/load-catalog";
import { addGuestPluginToGlobalConfig, openCodePluginNotice } from "@/lib/guests/opencode-plugin";
import { loadGuestServiceFailure, setGuestServiceSocketPath } from "@/lib/guests/service";
import { closeGuestTabsById } from "@/lib/guests/tabs";
import { checkGuestUpdates, updateGuest } from "@/lib/guests/updates";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { formatPathForDisplay } from "@/lib/utils";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ExtensionsPage } from "../../ui/extensions-page";

const installRequestTake = () => useGuestInstallRequestStore.getState().take();

export function ExtensionsPageHost(props: { testID?: string }) {
  const enterpriseMode = useHook(useEnterpriseMode);
  const pending = select(useGuestInstallRequestStore, (state) => state.request !== null);
  const homeDirectory = select(useDirectoryStore, (state) => state.homeDirectory);
  const installFolders = useHook(useInstallFolders);
  return (
    <ExtensionsPage
      testID={props.testID}
      loadGuestCatalog={loadGuestCatalog}
      reloadGuestCatalog={reloadGuestCatalog}
      addGuestPluginToGlobalConfig={addGuestPluginToGlobalConfig}
      formatPath={(path: string) => formatPathForDisplay(path, homeDirectory())}
      guestInstall={{ installGuest, setGuestEnabled, setGuestFolders, uninstallGuest, uploadGuestZip }}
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
