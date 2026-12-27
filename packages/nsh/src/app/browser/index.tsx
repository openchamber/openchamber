import { cleanup, platform, signal, untracked } from "nsh";

import { useDevServerWait } from "@/hooks/useDevServerWait";
import { IDLE_NAV_STATUS } from "@/lib/browser/contract";
import type { BrowserNavStatus } from "@/lib/browser/contract";
import {
  acceptsBrowserTabLoadRequest,
  forgetBrowserTabOpenedWithAddress,
  subscribeBrowserTabLoadRequests,
  wasBrowserTabOpenedWithAddress,
} from "@/lib/browser/devServerWait";
import { opensPreviewOutsideTheApp, shouldTunnelLoopbackUrl, toDisplayUrl } from "@/lib/browser/devTunnel";
import { normalizeBrowserUrl } from "@/lib/browser/url";
import { spaceIdOfLocation } from "@/lib/locations/location";
import { selectBrowserHistory, useBrowserHistoryStore } from "@/stores/useBrowserHistoryStore";
import { isZoneShown, resolveZoneActiveTab, zoneOfMode } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { browserPreviewAvailable } from "../../lib/browser/preview-availability";
import { useRightSlotStore } from "../../ported/components/layout/rightSlot";
import { memo, select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { BrowserPane } from "../../ui/browser-pane";
import type { BrowserPaneController } from "../../ui/browser-pane";
import { FolderGonePane } from "../../ui/folder-gone-pane";
import { SpacePreparing } from "../../ui/space-preparing";
import { createPanelSpace } from "../files/panel-space";
import { FrameBrowserPane, openBrowserPageOutside } from "./frame-pane";
import { createPageAnnotation } from "./page-annotation";
import { browserPartitionOf, desktopBrowserPage, partitionStoresAvailable, usesOwnStore } from "./desktop-page";
import { addressMarkOf, browserEmptyStateData, resolveBrowserAddress, BrowserTunnelFailed, isTunnelUnavailable, spaceMarkLabel } from "./browser-data";

export type BrowserPanelProps = {
  directory: string;
  tabId?: string;
  inContextWindow?: boolean;
  current?: boolean;
  testID?: string;
};

const sameTab = (a: ContextPanelTab | null, b: ContextPanelTab | null): boolean => (
  a === b || (a !== null && b !== null && a.id === b.id && a.ownerSessionId === b.ownerSessionId && a.usesUserLogins === b.usesUserLogins)
);

export function BrowserPanel(props: BrowserPanelProps) {
  if (!browserPreviewAvailable) return null;

  const directoryKey = memo(() => (props.directory ? normalizeContextPanelDirectoryKey(props.directory) : ""));
  const panel = select(useUIStore, (state) => {
    const key = directoryKey();
    return key ? state.contextPanelByDirectory[key] : undefined;
  });
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  const agentBrowserSharesLogins = select(useUIStore, (state) => state.agentBrowserSharesLogins);
  const chatCovered = select(useRightSlotStore, (state) => state.chatCovered);

  const zone = memo(() => zoneOfMode(placement(), "browser"));
  const activeTab = memo(() => {
    const current = panel();
    return current ? resolveZoneActiveTab(current, placement(), zone()) : null;
  });
  const tab = memo<ContextPanelTab | null>(() => {
    const current = panel();
    if (!current) return null;
    if (props.tabId) return current.tabs.find((entry) => entry.id === props.tabId && entry.mode === "browser") ?? null;
    const active = activeTab();
    return active?.mode === "browser" ? active : null;
  }, sameTab);
  const zoneOpen = memo(() => isZoneShown(panel(), placement(), zone()) && !(zone() === "bottom" && !props.inContextWindow && chatCovered()));
  const shown = memo(() => {
    const current = tab();
    return current !== null && activeTab()?.id === current.id;
  });

  const mounted = memo(() => {
    const current = tab();
    const key = directoryKey();
    if (!current || !key) return [];
    const agentProfile = current.ownerSessionId !== null && !current.usesUserLogins && !agentBrowserSharesLogins();
    return [{ tab: current, renderKey: `${key}\u0000${current.id}${agentProfile ? "\u0000agent" : ""}` }];
  });

  if (platform.os === "web") {
    const space = createPanelSpace(directoryKey);
    const current = () => props.current !== false;
    const panes = () => mounted().map((entry) => {
      const siteDirectory = (current() && space().contentDirectory) || directoryKey();
      return { tab: entry.tab, siteDirectory, renderKey: `${entry.renderKey}\u0000${siteDirectory}` };
    });
    return () => {
      if (current() && space().folderGone) return <FolderGonePane {...space().gone} />;
      if (current() && space().preparing) return <SpacePreparing />;
      return (
        <Each of={panes()} key={(entry) => entry.renderKey}>
          {(entry) => {
            const { tab, siteDirectory } = untracked(entry);
            return <FrameBrowserPane testID={props.testID} initialUrl={tab.targetPath ?? ""} directory={untracked(directoryKey)}
              siteDirectory={siteDirectory} tabID={tab.id} visible={current() && shown() && zoneOpen()} />;
          }}
        </Each>
      );
    };
  }

  const history = select(useBrowserHistoryStore, (state) => selectBrowserHistory(directoryKey())(state));
  const spaceMark = spaceMarkLabel(directoryKey);
  const emptyState = browserEmptyStateData(directoryKey, spaceMark);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  return (
    <Each of={mounted()} key={(entry) => entry.renderKey}>
      {(entry) => {
        const tab = untracked(entry).tab;
        const agentProfile = tab.ownerSessionId !== null && !tab.usesUserLogins && !untracked(agentBrowserSharesLogins);
        const partition = browserPartitionOf(untracked(directoryKey), agentProfile);
        const desktop = desktopBrowserPage({ partition, directory: directoryKey, ownerSessionId: tab.ownerSessionId, usesUserLogins: tab.usesUserLogins ?? false });
        const visible = () => shown() && zoneOpen();
        const status = signal<BrowserNavStatus>(IDLE_NAV_STATUS);
        let pane: BrowserPaneController | undefined;
        let hasShownPage = false;
        const tabDirectory = untracked(directoryKey);
        const startsRestored = Boolean(tab.targetPath) && !wasBrowserTabOpenedWithAddress(tabDirectory, tab.id);
        const restoredLoadRef = { current: startsRestored };
        forgetBrowserTabOpenedWithAddress(tabDirectory, tab.id);
        const wait = useHook(() => useDevServerWait({
          status: status(),
          directory: directoryKey(),
          visible: visible(),
          watchedOutOfSight: tab.ownerSessionId !== null,
          restoredLoadRef,
          reload: () => pane?.retry(),
        }));
        cleanup(subscribeBrowserTabLoadRequests(tabDirectory, tab.id, (url) => {
          if (!acceptsBrowserTabLoadRequest(untracked(status), hasShownPage)) return;
          untracked(wait).rearm();
          pane?.load(url);
        }));
        const annotation = desktop ? createPageAnnotation({
          page: desktop.page,
          url: () => { const current = untracked(status); return current.kind === "idle" ? "" : current.url; },
          directory: directoryKey,
        }) : null;
        return (
        <BrowserPane
          testID={props.testID}
          initialUrl={entry().tab.targetPath ?? ""}
          directory={directoryKey()}
          siteDirectory={directoryKey()}
          tabID={entry().tab.id}
          ownerSessionId={entry().tab.ownerSessionId}
          usesUserLogins={entry().tab.usesUserLogins}
          visible={visible()}
          panelOpen={zoneOpen()}
          normalizeUrl={normalizeBrowserUrl}
          resolveUrl={(url: string) => resolveBrowserAddress(url, directoryKey())}
          retunnels={(url: string) => shouldTunnelLoopbackUrl(url, directoryKey())}
          sessionReady={desktop ? desktop.sessionReady() : spaceIdOfLocation(directoryKey()) === null}
          tunnelFailedUrl={desktop?.sessionFailed() ? entry().tab.targetPath || "http://localhost/" : null}
          onController={(controller: BrowserPaneController) => { pane = controller; }}
          onStatus={(next: BrowserNavStatus) => {
            if (next.kind === "ready") hasShownPage = true;
            status.set(next);
          }}
          waitingForServer={wait().isWaitingForServer}
          isAnnotating={annotation?.active() ?? false}
          onAnnotate={annotation?.toggle}
          onHardReload={desktop?.onHardReload}
          onZoom={desktop?.onZoom}
          onOpenDevTools={desktop?.onOpenDevTools}
          isTunnelUnavailable={isTunnelUnavailable}
          renderTunnelFailed={(url: string) => <BrowserTunnelFailed testID={part("tunnel-failed")} directory={directoryKey()} url={url} />}
          toDisplayUrl={toDisplayUrl}
          history={history()}
          onRecordVisit={(visit: { url: string; title?: string }) => snapshot(useBrowserHistoryStore).recordVisit(directoryKey(), visit)}
          onForgetSuggestion={(url: string) => snapshot(useBrowserHistoryStore).forget(directoryKey(), url)}
          addressMarkOf={(address: string) => addressMarkOf(directoryKey(), address, spaceMark())}
          canOpenExternal={opensPreviewOutsideTheApp(directoryKey())}
          onOpenExternal={openBrowserPageOutside}
          emptyState={emptyState}
          partition={desktop && partitionStoresAvailable ? partition : undefined}
          incognito={!partitionStoresAvailable && usesOwnStore(partition)}
          onWebView={desktop?.onWebView}
          authRequest={desktop?.authRequest()}
          onAuthAnswer={desktop?.onAuthAnswer}
          onClearBrowsingData={partitionStoresAvailable ? desktop?.onClearBrowsingData : undefined}
          onColorSchemeChange={desktop?.onColorSchemeChange}
        />
        );
      }}
    </Each>
  );
}
