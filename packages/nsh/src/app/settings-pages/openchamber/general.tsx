import { platform, signal } from "nsh";
import type { Accessor } from "nsh";

import { saveDesktopRestartDrafts, useDesktopRestartDrafts } from "@/components/sections/openchamber/desktopRestartDrafts";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useOutboundProxySetting } from "@/hooks/useOutboundProxySetting";
import { useSharedOpenCodeService } from "@/hooks/useSharedOpenCodeService";
import { setDirectoryShowHidden, useDirectoryShowHidden } from "@/lib/directoryShowHidden";
import { fetchUserEnvironment, updateUserEnvironment } from "@/lib/environmentApi";
import { loadGuestCatalog } from "@/lib/guests/load-catalog";
import type { ConfigChangeScope } from "@/lib/configSync";
import { getDesktopLanAddress } from "@/lib/desktop";
import { loadDesktopSettings } from "@/lib/persistence";
import { restartOpenCodeWithFeedback } from "@/lib/restartOpenCode";
import { SHARED_SERVICE_RESTART_COMMAND, isConnectedToSharedOpenCodeService } from "@/lib/sharedOpenCodeService";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/combo";
import { getCustomizableShortcutActions } from "@/lib/shortcuts/schema";
import { useAgentMemoryStore } from "@/stores/useAgentMemoryStore";
import { reloadOpenCodeConfiguration } from "@/stores/useAgentsStore";
import { useEnterpriseMode, useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useManagedByText } from "@/hooks/useManagedByText";
import { useUIStore } from "@/stores/useUIStore";

import { desktopWindowsAvailable } from "../../../host/desktop-windows";
import { emitToPackagesUi } from "../../../host/window";
import { select } from "../../../state/bind";
import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { translateUi } from "../../../lib/i18n/ui-translate";
import { useDesktopQuakeMode } from "../../../ui/use-desktop-quake-mode";
import { desktopAppBridge, isLocalDesktop, restartDesktopApp } from "../desktop-bridge";

const CONFIG_SCOPES: readonly ConfigChangeScope[] = ["agents", "providers", "commands", "skills", "all"];
const isConfigScope = (scope: string): scope is ConfigChangeScope => CONFIG_SCOPES.some((known) => known === scope);

const phone = () => platform.idiom === "phone" || platform.idiom === "pad";
const desktop = () => desktopWindowsAvailable && !phone();

function sharedServiceCheck() {
  const results = signal(new Map<number, boolean>());
  const pending = new Set<number>();
  return (refreshKey: number) => {
    const known = results().get(refreshKey);
    if (known === undefined && !pending.has(refreshKey)) {
      pending.add(refreshKey);
      void isConnectedToSharedOpenCodeService().catch(() => false).then((connected) => {
        pending.delete(refreshKey);
        results.set(new Map(results()).set(refreshKey, connected));
      });
    }
    return known ?? false;
  };
}

export function generalData(): Accessor<OpenChamberChildSettings> {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const policy = select(useEnterprisePolicyStore, (state) => state.workflows);
  const pinnedBinary = select(useEnterprisePolicyStore, (state) => state.opencodeBinary);
  const networkBlocked = select(useEnterprisePolicyStore, (state) => state.networkAccessBlocked);
  const managedByText = useHook(() => useManagedByText());
  const sharedService = useHook(() => useSharedOpenCodeService());
  const outboundProxy = useHook(() => useOutboundProxySetting());
  const showHidden = useHook(() => useDirectoryShowHidden());
  const restartBlocked = select(useDesktopRestartDrafts, (state) => Boolean(state.blocked.network));
  const pendingRestart = select(useDesktopRestartDrafts, (state) => Boolean(state.patches.app || state.patches.network));
  const connectedToSharedService = sharedServiceCheck();
  const bridge = desktopAppBridge();
  const miniChatAction = getCustomizableShortcutActions().find((action) => action.id === "mini_chat_global") ?? null;
  const environment = { isMobile: isMobile(), isVSCode: false, isDesktopShell: desktop() };
  const listShells = async () => (await getRegisteredRuntimeAPIs()?.terminal.listShells?.()) ?? [];
  const restartOpenCode = () => restartOpenCodeWithFeedback(translateUi);
  return () => ({
    desktopApp: {
      desktop: bridge,
      restartDrafts: {
        setDraft: (owner, patch, blocked) => useDesktopRestartDrafts.getState().setDraft(owner, patch, blocked),
        networkBlocked: restartBlocked,
        save: saveDesktopRestartDrafts,
      },
    },
    tools: {
      workflowPolicy: policy(),
      managedByText: managedByText(),
      desktopShell: desktopWindowsAvailable,
      loadGuestCatalog,
      refreshAgentMemory: () => useAgentMemoryStore.getState().refresh(),
    },
    desktopNetwork: {
      isLocalDesktop: isLocalDesktop(),
      loadDesktopSettings,
      getDesktopLanAddress,
      restartDesktopApp,
      networkAccessBlocked: networkBlocked(),
      setRestartDraft: (owner, patch, blocked) => useDesktopRestartDrafts.getState().setDraft(owner, patch, blocked),
      hasPendingRestart: pendingRestart(),
      saveDesktopRestartDrafts,
    },
    interface: { ...environment, isMobile: isMobile() },
    quickAccess: {
      desktop: bridge,
      quake: (onError) => useDesktopQuakeMode(isLocalDesktop, onError),
      shortcuts: {
        format: (combo) => formatShortcutForDisplay(combo),
        getCustomizableShortcutActions,
        miniChatAction,
        unassigned: UNASSIGNED_SHORTCUT,
      },
    },
    cli: {
      pinnedBinary: pinnedBinary(),
      connectedToSharedService,
      isDesktopShell: desktop(),
      reloadOpenCodeConfiguration: (options) => reloadOpenCodeConfiguration({ message: options.message, scopes: options.scopes.filter(isConfigScope) }),
      restartOpenCode: async () => { await restartOpenCode(); },
      sharedServiceRestartCommand: SHARED_SERVICE_RESTART_COMMAND,
    },
    outboundProxy: { outboundProxySetting: outboundProxy() },
    environment: {
      enterpriseMode: enterpriseMode(),
      connectedToSharedService: sharedService(),
      fetchEnvironment: fetchUserEnvironment,
      updateEnvironment: updateUserEnvironment,
      restartOpenCode,
    },
    filesAndTerminal: {
      ...environment,
      isMobile: isMobile(),
      directoryShowHidden: showHidden(),
      setDirectoryShowHidden: (show) => setDirectoryShowHidden(show),
      listShells,
      shortcutLabels: { control: formatShortcutForDisplay("ctrl"), alt: formatShortcutForDisplay("alt") },
      onFileViewerPreviewChange: (enabled) => {
        emitToPackagesUi("openchamber:file-viewer-preview-mode-changed", { enabled });
      },
    },
    connectionAndPrivacy: { enterpriseMode: enterpriseMode() },
  });
}
