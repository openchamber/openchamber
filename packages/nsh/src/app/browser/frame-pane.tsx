import { cleanup, signal, untracked, View } from "nsh";

import { forgetBrowserTabOpenedWithAddress } from "@/lib/browser/devServerWait";
import {
  canOpenFrameExternally,
  DevTunnelUnavailableError,
  frameExternalUrl,
  hubThatRefusedPreview,
  resolveBrowsableUrl,
  resolveIframeBrowserUrl,
  tunnelsInThisBrowser,
} from "@/lib/browser/devTunnel";
import { suggestFromHistory } from "@/lib/browser/history";
import { BLANK_URL, normalizeBrowserUrl } from "@/lib/browser/url";
import { isExternalHttpUrl, parseUrlSafely } from "@/lib/externalUrlSafety";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { selectBrowserHistory, useBrowserHistoryStore } from "@/stores/useBrowserHistoryStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { openUrl } from "../../host/open-url";
import { PageFrame } from "../../host/page-frame";
import { t } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { BrowserEmptyState } from "../../ui/browser-empty-state";
import { BrowserFrame } from "../../ui/browser-frame";
import { BrowserToolbar } from "../../ui/browser-toolbar";
import { Spinner } from "../../ui/spinner";
import { addressMarkOf, browserEmptyStateData, BrowserTunnelFailed, spaceMarkLabel } from "./browser-data";

export type FrameBrowserPaneProps = {
  initialUrl: string;
  directory: string;
  siteDirectory: string;
  tabID: string;
  visible: boolean;
  showHome?: boolean;
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  testID?: string;
};

export function openBrowserPageOutside(url: string): void {
  if (!isExternalHttpUrl(url)) return;
  const parsed = parseUrlSafely(url.trim());
  if (parsed) void openUrl(parsed.toString()).catch(() => undefined);
}

type Shown =
  | { kind: "empty" }
  | { kind: "resolving" }
  | { kind: "page"; url: string }
  | { kind: "unreachable"; url: string }
  | { kind: "failed"; url: string; onlyOnHub: string | null; retryable: boolean };

const EMPTY: Shown = { kind: "empty" };

const failureOf = (url: string, cause: Error): Shown => (cause instanceof DevTunnelUnavailableError
  ? { kind: "failed", url, onlyOnHub: cause.onlyOnHub, retryable: cause.retryable }
  : { kind: "failed", url, onlyOnHub: null, retryable: true });

export function FrameBrowserPane(props: FrameBrowserPaneProps) {
  const { directory: tabsDirectory, siteDirectory: directory, tabID, showHome = false } = untracked(() => ({ ...props }));
  const normalized = normalizeBrowserUrl(untracked(() => props.initialUrl));
  const startUrl = normalized === BLANK_URL ? "" : normalized;
  const address = signal(startUrl);
  const shown = signal<Shown>(EMPTY);
  const visited = signal<readonly string[]>(startUrl ? [startUrl] : []);
  const position = signal(startUrl ? 0 : -1);
  const reloads = signal(0);
  let navigation = 0;
  cleanup(() => { navigation += 1; });
  forgetBrowserTabOpenedWithAddress(normalizeContextPanelDirectoryKey(tabsDirectory), tabID);

  const persistUrl = (url: string) => {
    if (tabsDirectory && tabID) snapshot(useUIStore).setContextPanelTabTargetPath(tabsDirectory, tabID, url);
  };
  const loadAddress = (url: string) => {
    navigation += 1;
    const request = navigation;
    if (!tunnelsInThisBrowser(url, directory)) {
      const resolved = resolveIframeBrowserUrl(url, directory);
      shown.set(resolved ? { kind: "page", url: resolved } : { kind: "unreachable", url });
      return;
    }
    shown.set({ kind: "resolving" });
    resolveBrowsableUrl(url, directory).then(
      (resolved) => { if (request === navigation) shown.set({ kind: "page", url: resolved }); },
      (cause) => { if (request === navigation) shown.set(failureOf(url, cause)); },
    );
  };
  if (startUrl) untracked(() => loadAddress(startUrl));

  const navigate = (value: string) => {
    const next = normalizeBrowserUrl(value);
    if (next === BLANK_URL) return;
    address.set(next);
    loadAddress(next);
    persistUrl(next);
    snapshot(useBrowserHistoryStore).recordVisit(directory, { url: next });
    const kept = visited().slice(0, position() + 1);
    if (kept.at(-1) !== next) kept.push(next);
    visited.set(kept);
    position.set(kept.length - 1);
  };
  const goHome = () => {
    navigation += 1;
    address.set("");
    shown.set(EMPTY);
    position.set(-1);
    persistUrl("");
  };
  const goTo = (index: number) => {
    const next = visited()[index];
    if (!next) return;
    position.set(index);
    address.set(next);
    loadAddress(next);
    persistUrl(next);
  };
  const goBack = () => {
    if (showHome && position() === 0) goHome();
    else goTo(position() - 1);
  };
  const reload = () => {
    const current = visited()[position()];
    if (current && tunnelsInThisBrowser(current, directory)) loadAddress(current);
    else reloads.set(reloads() + 1);
  };
  const loadedUrl = () => {
    const current = shown();
    return current.kind === "page" ? current.url : "";
  };
  const openOutside = () => {
    const from = address();
    frameExternalUrl(from, loadedUrl(), directory).then(openBrowserPageOutside, (cause) => shown.set(failureOf(from, cause)));
  };

  const { registerBackHandler } = untracked(() => ({ registerBackHandler: props.registerBackHandler }));
  if (registerBackHandler) {
    registerBackHandler(() => untracked(() => {
      if (position() < 0) return false;
      goBack();
      return true;
    }));
    cleanup(() => registerBackHandler(null));
  }

  const history = select(useBrowserHistoryStore, selectBrowserHistory(directory));
  const spaceMark = spaceMarkLabel(() => directory);
  const emptyState = browserEmptyStateData(() => directory, spaceMark);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const frames = () => (loadedUrl() ? [{ url: loadedUrl(), key: `${loadedUrl()}|${reloads()}` }] : []);
  const refusingHub = () => (nodeIdOfLocation(directory) === null ? null : hubThatRefusedPreview());

  return (
    <View testID={props.testID} class="absolute inset-0 flex-col bg-background">
      <BrowserToolbar
        testID={part("toolbar")}
        address={address()}
        onAddressChange={(value: string) => address.set(value)}
        onSubmit={navigate}
        onHome={showHome ? goHome : undefined}
        suggestions={suggestFromHistory(history(), address())}
        onForgetSuggestion={(url: string) => snapshot(useBrowserHistoryStore).forget(directory, url)}
        onBack={goBack}
        onForward={() => goTo(position() + 1)}
        onReload={reload}
        onOpenExternal={openOutside}
        addressMark={addressMarkOf(directory, address(), spaceMark())}
        canOpenExternal={shown().kind !== "unreachable" && shown().kind !== "failed" && canOpenFrameExternally(address(), loadedUrl(), directory)}
        canGoBack={position() > 0 || (showHome && position() === 0)}
        canGoForward={position() < visited().length - 1}
        isLoading={false}
      />
      <View testID={part("stage")} class="relative min-h-0 flex-1 bg-background">
        <Each of={frames()} key={(frame) => frame.key}>
          {(frame) => <BrowserFrame testID={part("page")} src={untracked(frame).url} title={t("contextPanel.browser.frameTitle")} renderFrame={PageFrame} />}
        </Each>
        {() => {
          const current = shown();
          switch (current.kind) {
            case "page": return null;
            case "resolving": return (
              <View testID={part("resolving")} class="absolute inset-0 items-center justify-center bg-background">
                <Spinner class="size-5 text-muted-foreground" accessibilityLabel={t("common.loading")} />
              </View>
            );
            case "failed": return (
              <BrowserTunnelFailed testID={part("tunnel-failed")} directory={directory} url={current.url} onlyOnHub={current.onlyOnHub}
                onRetry={current.retryable ? () => loadAddress(current.url) : undefined} />
            );
            case "unreachable": return <BrowserTunnelFailed testID={part("unreachable")} directory={directory} url={current.url} onlyOnHub={refusingHub()} />;
            case "empty": return <BrowserEmptyState testID={part("empty")} onOpen={navigate} directory={directory} visible={props.visible} {...emptyState} />;
          }
        }}
      </View>
    </View>
  );
}
