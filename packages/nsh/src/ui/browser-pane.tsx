import { platform, signal, Text, untracked, View, WebView } from "nsh";
import type { JSX, KeyEvent, WebViewNavigation, WebViewRef } from "nsh";

import type { BrowserColorScheme } from "@/components/browser/BrowserDeviceBar";
import type { BrowserAuthRequest, BrowserCredentials } from "@/hooks/useBrowserAuthRequests";
import { suggestFromHistory } from "@/lib/browser/history";
import type { BrowserHistoryEntry } from "@/lib/browser/history";
import type { BrowserNavStatus } from "@/lib/browser/contract";
import { FILL_VIEWPORT, fitViewport } from "@/lib/browser/viewport";
import type { BrowserViewport } from "@/lib/browser/viewport";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { BrowserAuthPrompt } from "./browser-auth-prompt";
import { BrowserDeviceBar } from "./browser-device-bar";
import { BrowserEmptyState } from "./browser-empty-state";
import type { BrowserEmptyStateProps } from "./browser-empty-state";
import { BrowserToolbar } from "./browser-toolbar";
import { cx } from "./class-names";
import { Spinner } from "./spinner";

export type BrowserPaneProps = {
  initialUrl: string;
  directory: string;
  siteDirectory: string;
  tabID: string;
  ownerSessionId: string | null;
  usesUserLogins?: boolean;
  showHome?: boolean;
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  visible: boolean;
  panelOpen?: boolean;
  normalizeUrl?: (value: string) => string;
  resolveUrl?: (url: string) => Promise<string>;
  toDisplayUrl?: (url: string) => string;
  history?: readonly BrowserHistoryEntry[];
  onRecordVisit?: (entry: { url: string; title?: string }) => void;
  onForgetSuggestion?: (url: string) => void;
  addressMark?: { icon: "instance"; label: string };
  addressMarkOf?: (address: string) => { icon: "instance"; label: string } | undefined;
  canOpenExternal?: boolean;
  onOpenExternal?: (url: string) => void;
  isAnnotating?: boolean;
  onAnnotate?: () => void;
  waitingForServer?: boolean;
  isTunnelUnavailable?: (error: Error) => boolean;
  tunnelFailedUrl?: string | null;
  renderTunnelFailed?: (url: string) => JSX.Element;
  onClearBrowsingData?: (what: "cookies" | "cache") => void;
  onOpenDevTools?: () => void;
  onHardReload?: () => void;
  onZoom?: (factor: number) => void;
  onColorSchemeChange?: (scheme: BrowserColorScheme) => void;
  partition?: string;
  incognito?: boolean;
  onWebView?: (page: { ref: WebViewRef; url: () => string }) => void;
  onStatus?: (status: BrowserNavStatus) => void;
  onController?: (controller: BrowserPaneController) => void;
  retunnels?: (url: string) => boolean;
  sessionReady?: boolean;
  authRequest?: BrowserAuthRequest | null;
  onAuthAnswer?: (credentials: BrowserCredentials | null) => void;
  emptyState?: Omit<BrowserEmptyStateProps, "onOpen" | "directory" | "visible" | "testID">;
  testID?: string;
};

export type BrowserPaneController = { load: (url: string) => void; retry: () => void };

const BLANK_URL = "about:blank";
const ZOOM_STEP = 0.5;
const ZOOM_MIN = -3;
const ZOOM_MAX = 4;

export type BrowserNavigation = { url: string; canGoBack: boolean; canGoForward: boolean; loading: boolean };

export const isRealPageUrl = (url: string): boolean => url.length > 0 && url !== BLANK_URL;

export const nextBrowserNavigation = (previous: BrowserNavigation, event: WebViewNavigation): BrowserNavigation => ({
  url: isRealPageUrl(event.url) ? event.url : previous.url,
  canGoBack: event.canGoBack,
  canGoForward: event.canGoForward,
  loading: event.loading,
});

const TERMINATED = "ERR_NSH_WEBVIEW_TERMINATED";
const CHROMIUM_LOAD_ERRORS = new Map([
  ["NSURLErrorDomain:-1001", -118],
  ["NSURLErrorDomain:-1003", -105],
  ["NSURLErrorDomain:-1004", -102],
  ["NSURLErrorDomain:-1005", -101],
  ["NSURLErrorDomain:-1017", -324],
]);
const UNKNOWN_LOAD_ERROR = -2_000;
const REPLACED_LOADS = new Set(["NSURLErrorDomain:-999", "WebKitErrorDomain:102"]);

export type PageFailure = { crashed: boolean; code: number; description: string };

export function pageFailureOf(event: { message: string; code?: string }): PageFailure | null {
  const code = event.code ?? "";
  if (REPLACED_LOADS.has(code)) return null;
  return { crashed: code === TERMINATED, code: CHROMIUM_LOAD_ERRORS.get(code) ?? UNKNOWN_LOAD_ERROR, description: event.message };
}

export function BrowserPane(props: BrowserPaneProps) {
  const normalize = (value: string) => props.normalizeUrl?.(value) ?? value.trim();
  const display = (url: string) => props.toDisplayUrl?.(url) ?? url;
  const startUrl = untracked(() => {
    const normalized = normalize(props.initialUrl);
    return normalized && normalized !== BLANK_URL ? normalized : "";
  });
  let webview: WebViewRef | undefined;
  const webviewRef = signal<WebViewRef | null>(null);
  const src = signal(startUrl ? null : BLANK_URL);
  const address = signal(startUrl);
  const navigation = signal<BrowserNavigation>({ url: "", canGoBack: false, canGoForward: false, loading: false });
  const failed = signal<PageFailure | null>(null);
  const tunnelFailed = signal<string | null>(null);
  const zoomLevel = signal(0);
  const showDeviceBar = signal(false);
  const viewport = signal<BrowserViewport>(FILL_VIEWPORT);
  const colorScheme = signal<BrowserColorScheme>("system");
  const stageSize = signal({ width: 0, height: 0 });
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const persistUrl = (url: string) => {
    if (!url || url === BLANK_URL || !props.directory || !props.tabID) return;
    snapshot(useUIStore).setContextPanelTabTargetPath(props.directory, props.tabID, url);
  };

  let requested = "";
  const retunneled = new Set<string>();
  const show = (target: string) => {
    requested = target;
    if (!webview) src.set(target);
    else webview.load({ src: target });
  };
  const retry = () => {
    if (requested && untracked(failed)) webview?.load({ src: requested });
    else webview?.reload();
  };
  const needsTunnel = (error: Error, url: string) => props.isTunnelUnavailable?.(error) || props.retunnels?.(url);
  const load = (value: string) => {
    const next = normalize(value);
    if (!next || next === BLANK_URL) return;
    address.set(next);
    failed.set(null);
    tunnelFailed.set(null);
    void (props.resolveUrl?.(next) ?? Promise.resolve(next)).then(show, (error) => {
      if (needsTunnel(error, next)) tunnelFailed.set(next);
      else show(next);
    });
  };
  if (startUrl) {
    void (props.resolveUrl?.(startUrl) ?? Promise.resolve(startUrl)).then(show, (error) => {
      if (!needsTunnel(error, startUrl)) {
        show(startUrl);
        return;
      }
      tunnelFailed.set(startUrl);
      src.set(BLANK_URL);
    });
  }
  const tunnelFailedUrl = () => tunnelFailed() ?? props.tunnelFailedUrl ?? null;

  const applyZoom = (level: number) => {
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, level));
    zoomLevel.set(next);
    props.onZoom?.(Math.pow(1.2, next));
  };

  untracked(() => props.onController?.({
    load: (url) => {
      retunneled.clear();
      load(url);
    },
    retry,
  }));

  const onFailed = (event: { message: string; code?: string }) => {
    navigation.set({ ...untracked(navigation), loading: false });
    const failure = pageFailureOf(event);
    if (!failure) return;
    const url = requested || untracked(navigation).url;
    if (!failure.crashed && props.retunnels?.(url) && !retunneled.has(url)) {
      retunneled.add(url);
      load(url);
      return;
    }
    failed.set(failure);
    props.onStatus?.({ kind: "failed", url, ...failure });
  };

  const onNavigation = (event: WebViewNavigation) => {
    if (isRealPageUrl(event.url)) {
      requested = event.url;
      if (event.loading) failed.set(null);
      props.onStatus?.(event.loading ? { kind: "loading", url: event.url } : { kind: "ready", url: event.url, title: event.title });
    }
    navigation.set(nextBrowserNavigation(untracked(navigation), event));
    if (isRealPageUrl(event.url)) {
      const shown = display(event.url);
      address.set(shown);
      persistUrl(shown);
      if (!event.loading) props.onRecordVisit?.({ url: shown, title: event.title });
    }
  };

  const suggestions = () => suggestFromHistory(props.history ?? [], address());
  const layout = () => fitViewport(viewport(), stageSize());
  const isLoading = () => navigation().loading;

  const hardReload = () => {
    if (props.onHardReload && !failed()) props.onHardReload();
    else retry();
  };
  const reloadShortcut = (event: KeyEvent) => {
    const mac = platform.os === "macos" || platform.os === "ios";
    const { platform: command, control, alt, shift } = event.modifiers;
    const mod = mac ? command && !control : control && !command;
    if (!mod || alt || event.repeat || event.key.toLowerCase() !== "r") return;
    if (shift) hardReload();
    else retry();
  };

  return (
    <View testID={props.testID} class="absolute inset-0 flex-col bg-background" onKeyDown={reloadShortcut}>
      <BrowserToolbar
        testID={part("toolbar")}
        address={address()}
        onAddressChange={(value: string) => address.set(value)}
        onSubmit={(value: string) => {
          retunneled.clear();
          load(value);
        }}
        suggestions={suggestions()}
        onForgetSuggestion={(url: string) => props.onForgetSuggestion?.(url)}
        onBack={() => webview?.goBack()}
        onForward={() => webview?.goForward()}
        onReload={() => {
          if (isLoading()) webview?.stopLoading();
          else retry();
        }}
        onOpenExternal={() => props.onOpenExternal?.(navigation().url || address())}
        addressMark={props.addressMarkOf ? props.addressMarkOf(address()) : props.addressMark}
        canOpenExternal={props.canOpenExternal ?? true}
        canGoBack={navigation().canGoBack}
        canGoForward={navigation().canGoForward}
        isLoading={isLoading()}
        onAnnotate={props.onAnnotate}
        isAnnotating={props.isAnnotating ?? false}
        onOpenDevTools={props.onOpenDevTools}
        onHardReload={hardReload}
        onZoomIn={() => applyZoom(zoomLevel() + ZOOM_STEP)}
        onZoomOut={() => applyZoom(zoomLevel() - ZOOM_STEP)}
        onZoomReset={() => applyZoom(0)}
        zoomPercent={Math.round(Math.pow(1.2, zoomLevel()) * 100)}
        onClearCookies={props.onClearBrowsingData ? () => props.onClearBrowsingData?.("cookies") : undefined}
        onClearCache={props.onClearBrowsingData ? () => props.onClearBrowsingData?.("cache") : undefined}
        onToggleDeviceBar={() => showDeviceBar.set(!showDeviceBar())}
        isDeviceBarOpen={showDeviceBar()}
      />
      {showDeviceBar() ? (
        <BrowserDeviceBar
          viewport={viewport()}
          onViewportChange={(next: BrowserViewport) => viewport.set(next)}
          colorScheme={colorScheme()}
          onColorSchemeChange={(scheme: BrowserColorScheme) => {
            colorScheme.set(scheme);
            props.onColorSchemeChange?.(scheme);
          }}
          scale={layout()?.scale ?? 1}
          panelSize={stageSize()}
        />
      ) : null}
      <View
        testID={part("stage")}
        onLayout={({ bounds }) => stageSize.set({ width: bounds.size.width, height: bounds.size.height })}
        class={cx("relative min-h-0 flex-1 overflow-hidden bg-background", layout() && "items-center justify-center bg-surface-muted")}
      >
        {src() !== null && props.sessionReady !== false ? (
          <WebView
            testID={part("page")}
            ref={(node) => {
              webview = node;
              webviewRef.set(node);
              props.onWebView?.({ ref: node, url: () => untracked(navigation).url });
            }}
            src={src() ?? BLANK_URL}
            dataPartition={props.partition}
            incognito={props.incognito ?? false}
            onLoadStart={onNavigation}
            onLoad={(event) => {
              onNavigation(event);
              if (zoomLevel() !== 0) applyZoom(zoomLevel());
            }}
            onNavigationStateChange={onNavigation}
            onError={onFailed}
            class={layout() ? "shrink-0 shadow-[0_2px_18px_rgba(0,0,0,0.28)]" : "size-full"}
            style={layout()
              ? { width: layout()?.width, height: layout()?.height, transform: [{ scale: layout()?.scale ?? 1 }] }
              : undefined}
          />
        ) : null}
        {src() !== null && !startUrl && !navigation().url && !isLoading() ? (
          <BrowserEmptyState
            testID={part("empty")}
            onOpen={load}
            directory={props.siteDirectory}
            visible={props.visible}
            fetchDevServers={props.emptyState?.fetchDevServers}
            resolveServers={props.emptyState?.resolveServers}
            clearAnnouncedDevServers={props.emptyState?.clearAnnouncedDevServers}
            hiddenPorts={props.emptyState?.hiddenPorts}
            hideDevServerPort={props.emptyState?.hideDevServerPort}
            showHiddenDevServerPorts={props.emptyState?.showHiddenDevServerPorts}
            remoteOnly={props.emptyState?.remoteOnly}
            previewUnreachable={props.emptyState?.previewUnreachable}
            insideSpace={props.emptyState?.insideSpace}
            spaceMark={props.emptyState?.spaceMark}
            spaceStopped={props.emptyState?.spaceStopped}
            mobileSurface={props.emptyState?.mobileSurface}
            pointerCoarse={props.emptyState?.pointerCoarse}
          />
        ) : null}
        {props.waitingForServer ? (
          <View testID={part("waiting")} accessibilityLiveRegion="polite" class="absolute inset-0 items-center justify-center gap-2 bg-background p-6">
            <Spinner class="mb-1 size-5 text-muted-foreground" />
            <Text class="text-center text-[14px] leading-[20px] font-semibold text-foreground">{t("contextPanel.browser.waitingForServer")}</Text>
            <Text class="text-center text-[12px] leading-[17px] text-muted-foreground">{t("contextPanel.browser.waitingForServerHint")}</Text>
          </View>
        ) : null}
        {tunnelFailedUrl() && props.renderTunnelFailed ? props.renderTunnelFailed(tunnelFailedUrl() ?? "") : null}
        {failed() && !tunnelFailedUrl() && !props.waitingForServer ? (
          <View testID={part("failed")} class="absolute inset-0 items-center justify-center gap-2 bg-background p-6">
            <Text class="text-center text-[14px] leading-[20px] font-semibold text-foreground">
              {failed()?.crashed ? t("contextPanel.browser.crashed") : t("contextPanel.browser.loadFailed")}
            </Text>
            <Text class="text-center text-[12px] leading-[17px] text-muted-foreground">
              {failed()?.crashed ? t("contextPanel.browser.crashedHint") : failed()?.description || t("contextPanel.browser.loadFailedUnknown")}
            </Text>
          </View>
        ) : null}
        {isLoading() ? (
          <View testID={part("progress")} class="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden">
            <View class="h-full w-1/3 bg-primary" />
          </View>
        ) : null}
        <BrowserAuthPrompt testID={part("auth")} request={props.authRequest ?? null} answer={props.onAuthAnswer} />
      </View>
    </View>
  );
}
