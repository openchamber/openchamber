import { appInfo, Notifications, UrlScheme } from "nsh";
import { BrowserNative } from "openchamber-native";
import { Application, focusedWindow, windows } from "nsh/desktop";
import type { MenuItem, WindowRef } from "nsh/desktop";
import { z } from "zod";

import { NativeEvents } from "./native-events";
import { DesktopNotifications, notificationInputSchema, trackerItemTarget, type NotificationInput, type TrackerItemTarget } from "./notifications";
import type { OtherWindows } from "./other-windows";
import type { WindowLink } from "./window-link";
import { deepLinkHostForRuntimeKey, linksFromLaunchArgs, setDeepLinkScheme, type SessionLinkTarget, type WorkflowRunTarget } from "./links";
import type { MenuShortcuts } from "./menu";
import { TrayController, type TrayAction, type TraySnapshot } from "./tray";
import { ShellHostLinks } from "./shell-host-links";
import { ShellLinks } from "./shell-links";
import { ShellMenu } from "./shell-menu";
import { ShellQuit } from "./shell-quit";
import { MAIN } from "./shell-types";
import { DesktopHotkeys, type MiniChatTarget } from "./hotkeys";
import { IdleUpdateQueue } from "./idle-update";
import { flushDesktopState } from "./persistence";
import { DesktopServerLink, type ServerRequestMethod } from "./server";
import { KeepAwakeControl } from "./keep-awake";
import { readFlag, writeFlag } from "./settings";
import { DesktopUpdater } from "./updater";
import { watchLocalWork } from "./work-stream";
import type { DesktopPlatform, DesktopValue, DesktopShellOptions, WindowSummary, WindowAction, Listener, HostAction, SupportedSetting, HostWindowTarget } from "./shell-types";

export type { DesktopPlatform, DesktopValue, DesktopEvent, DesktopShellOptions, WindowAction } from "./shell-types";

const updateOfferSchema = z.looseObject({ available: z.boolean(), installBlocked: z.string().optional() });

export class DesktopShell {
  readonly platform: DesktopPlatform;
  private readonly options: DesktopShellOptions;
  private readonly listeners = new Map<string, Map<string, Set<Listener>>>();
  private readonly runtimeKeys = new Map<string, string>();
  private readonly stops: (() => void)[] = [];
  private pendingTrackerItem: { target: TrackerItemTarget; at: number } | null = null;
  private readonly notifications = new DesktopNotifications();
  readonly nativeEvents = new NativeEvents((event, detail) => this.emitAll(event, detail));
  private readonly modesBeforeFullScreen = new Map<string, "normal" | "maximized">();
  private readonly appMenu: ShellMenu;
  private readonly hostLinks: ShellHostLinks;
  private readonly quit: ShellQuit;
  private readonly links: ShellLinks;
  readonly hotkeys: DesktopHotkeys;
  readonly idleUpdate: IdleUpdateQueue;
  readonly keepAwake = new KeepAwakeControl(watchLocalWork);
  readonly server: DesktopServerLink;
  private tray: TrayController | null = null;
  private trayLocale = "en";
  readonly updater = new DesktopUpdater({
    progress: (detail) => this.emitAll("openchamber:update-progress", detail),
    downloaded: (version) => this.emitAll("openchamber:update-downloaded", { version }),
  });
  private others: OtherWindows | null = null;
  private readonly uiReady = new Set<string>();
  private readonly summaries = new Map<string, WindowSummary>();
  private readonly waitingForWindow: { windowId?: string; hostId?: string; event: string; detail: DesktopValue | undefined }[] = [];
  private mainClosed = false;
  private lastFocused = MAIN;
  private minimizeToTray: boolean | undefined;
  private traySetting: Promise<boolean> | null = null;
  private readonly closingWindows = new Map<string, Promise<void>>();
  private openBackgroundWindow: (() => void) | null = null;
  private autoUpdatesStarted = false;
  private readonly deferredTrayActions: TrayAction[] = [];

  constructor(options: DesktopShellOptions) {
    this.options = options;
    this.platform = options.platform;
    if (options.deepLinkScheme) setDeepLinkScheme(options.deepLinkScheme);
    this.server = new DesktopServerLink(
      () => void this.restart(),
      (payload) => void this.notify(MAIN, notificationInputSchema.parse({ payload })),
      (method) => this.answerServer(method),
      () => this.focusedId() !== null,
    );
    this.idleUpdate = new IdleUpdateQueue({
      readIdle: options.readUpdateIdle ?? (() => this.server.updateIdle()),
      onChange: (snapshot) => this.emitAll("openchamber:idle-update", snapshot),
      showCountdown: options.showIdleUpdateCountdown ?? (() => undefined),
      install: async () => {
        await this.quit.prepare(true);
        await this.updater.installAndRestart().catch((error) => { this.quit.installFailed(); throw error; });
      },
    });
    this.hotkeys = new DesktopHotkeys({
      mainWindow: () => this.mainWindow(),
      openMiniChat: this.openMiniChatFrom(() => this.primaryId()),
      toggleMiniChat: () => this.others?.toggleMiniChat() ?? false,
      hasAppWindow: () => this.primaryId() !== null,
      revealMainWindow: () => this.revealMainWindow(),
    });
    this.appMenu = new ShellMenu({
      platform: options.platform,
      linked: () => this.link !== null,
      openMiniChat: this.openMiniChatFrom(() => this.focusedId() ?? this.primaryId()),
      isMiniChat: (windowId) => this.others?.isMiniChat(windowId) ?? false,
      target: () => this.focusedId() ?? this.primaryId() ?? windows()[0]?.id ?? null,
      emit: (windowId, event, detail) => this.emit(windowId, event, detail),
      emitAll: (event) => this.emitAll(event),
      toPrimary: (event, detail) => this.toPrimary(event, detail),
      act: (windowId, action) => this.act(windowId, action),
      revealMainWindow: () => this.revealMainWindow(),
      openAppWindow: () => this.openAppWindow(),
      restart: () => this.restart(),
    });
    this.hostLinks = new ShellHostLinks({
      menuLocale: () => this.appMenu.locale,
      revealMainWindow: () => this.revealMainWindow(),
      toPrimary: (event) => this.toPrimary(event),
    });
    this.links = new ShellLinks({
      fallbackMs: options.sessionLinkFallbackMs,
      hostLinks: this.hostLinks,
      primaryId: () => this.primaryId(),
      revealMainWindow: () => this.revealMainWindow(),
      emitAll: (event, detail) => this.emitAll(event, detail),
      toPrimary: (event, detail) => this.toPrimary(event, detail),
      openServerNotification: (id) => this.openServerNotification(id),
    });
    this.quit = new ShellQuit({
      platform: options.platform,
      updater: this.updater,
      server: this.server,
      idleUpdate: this.idleUpdate,
      hotkeys: this.hotkeys,
      keepAwake: this.keepAwake,
      flushOthers: async () => { await this.others?.flush(); },
      revealMainWindow: () => this.revealMainWindow(),
      quitting: (now) => { if (!this.link) this.emitAll("openchamber:quitting", now); },
    });
  }

  get link(): WindowLink | null {
    return this.options.link ?? null;
  }

  get openMiniChat() {
    return this.options.openMiniChat ?? null;
  }

  private openMiniChatFrom(opener: () => string | null) {
    const open = this.options.openMiniChat;
    return open ? (target: MiniChatTarget) => open({ ...target, opener: opener() ?? undefined }) : null;
  }

  get openContextWindow() {
    return this.options.openContextWindow ?? null;
  }

  get openHostWindow() {
    return this.options.openHostWindow ?? null;
  }

  hostOf(windowId: string): string {
    return deepLinkHostForRuntimeKey(this.runtimeKeys.get(windowId)) || (this.others?.requestedHost(windowId) ?? "");
  }

  openOnHost(target: HostWindowTarget): void {
    const open = [...(this.mainWindow() && !this.mainClosed ? [MAIN] : []), ...(this.others?.appWindowIds() ?? [])];
    const shown = open.find((id) => this.hostOf(id) === target.hostId);
    if (!shown) {
      this.options.openHostWindow?.(target);
      return;
    }
    if (target.route) this.toWindow(shown, target.hostId, target.route);
    this.act(shown, "focus");
  }

  toWindow(windowId: string, hostId: string, { event, detail }: NonNullable<HostWindowTarget["route"]>): void {
    if (windowId === MAIN || this.uiReady.has(windowId)) this.emit(windowId, event, detail);
    else this.waitingForWindow.push({ windowId, hostId, event, detail });
  }

  start(): () => void {
    this.stops.push(UrlScheme.on("open", ({ url }) => this.openLinks([url])));
    this.stops.push(Notifications.on("press", ({ id }) => this.pressNotification(id)));
    this.stops.push(Application.on("secondInstance", ({ args }) => {
      if (linksFromLaunchArgs(args).length === 0) this.revealMainWindow();
    }));
    this.stops.push(Application.on("reopen", () => {
      if (!this.others?.act(this.lastFocused, "focus")) this.revealMainWindow();
    }));
    if (!this.options.deferAutoUpdates) this.startAutoUpdates();
    if (this.platform !== "macos" && !appInfo().development) {
      void this.server.reconcileLoginItem().catch((error) => console.warn("[desktop] could not reconcile login item:", error));
    }
    this.stops.push(Application.on("quitRequest", () => { void this.requestQuit(); }));
    this.stops.push(Application.on("quit", () => this.quit.prepare(this.updater.hasDownloaded())));
    if (!appInfo().development) void this.quit.followSignals().catch((error: Error) => console.warn(`[desktop] ${error.message}`));
    if (this.platform !== "macos") {
      Application.setQuitMode("explicit");
      this.stops.push(Application.on("lastWindowClosed", () => { void this.requestQuit(false, false); }));
    }
    if (BrowserNative.engineDrafts()) {
      this.nativeEvents.relayBrowser();
      void BrowserNative.restrictSpacePreviews().catch((error: Error) => console.warn(`[desktop] space previews: ${error.message}`));
    }
    void this.hotkeys.apply();
    void this.keepAwake.start().catch((error: Error) => console.warn("[desktop] could not start keep-awake:", error));
    if (this.minimizeToTraySupported()) void this.readTraySetting();
    return () => {
      this.keepAwake.dispose();
      this.hotkeys.dispose();
      this.idleUpdate.stop();
      for (const stop of this.stops.splice(0)) stop();
      this.tray?.dispose();
      this.links.dispose();
    };
  }

  listen(windowId: string, event: string, listener: Listener): () => void {
    const byEvent = this.listeners.get(windowId) ?? new Map<string, Set<Listener>>();
    this.listeners.set(windowId, byEvent);
    const set = byEvent.get(event) ?? new Set<Listener>();
    byEvent.set(event, set);
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) byEvent.delete(event);
    };
  }

  emit(windowId: string, event: string, detail?: DesktopValue): void {
    if (this.others?.emit(windowId, event, detail)) return;
    for (const listener of [...(this.listeners.get(windowId)?.get(event) ?? [])]) {
      try {
        listener({ payload: detail });
      } catch (error) {
        console.error(`[desktop] listener failed for ${event}:`, error);
      }
    }
    this.options.dispatch?.(windowId, event, detail);
  }

  emitAll(event: string, detail?: DesktopValue): void {
    for (const window of windows()) this.emit(window.id, event, detail);
    for (const id of this.others?.ids() ?? []) this.emit(id, event, detail);
  }

  otherWindows(create: () => OtherWindows): OtherWindows {
    this.others ??= create();
    return this.others;
  }

  focusedId(): string | null {
    return focusedWindow()?.id ?? this.others?.focusedId() ?? null;
  }

  focusChanged(windowId: string, focused: boolean): void {
    if (focused) this.lastFocused = windowId;
    if (this.link) this.link.focusChanged(focused);
    else void this.server.pushFocus();
  }

  private primaryId(): string | null {
    return this.mainWindow() && !this.mainClosed ? MAIN : this.others?.appWindowId() ?? null;
  }

  isPrimary(windowId: string): boolean {
    return windowId === this.primaryId();
  }

  keepsLastChatOf(windowId: string, runtimeKey: string | undefined): boolean {
    return this.isPrimary(windowId) || (runtimeKey !== undefined && runtimeKey !== this.windowRuntimeKey(this.primaryId() ?? ""));
  }

  private toPrimary(event: string, detail?: DesktopValue): void {
    const target = this.primaryId();
    if (target === MAIN || (target && this.uiReady.has(target))) this.emit(target, event, detail);
    else if (this.mainClosed) this.waitingForWindow.push({ event, detail });
    else this.emit(MAIN, event, detail);
  }

  mainWindow(): WindowRef | null {
    return windows().find((window) => window.id === MAIN) ?? null;
  }

  revealMainWindow(): boolean {
    const target = this.primaryId() ?? windows()[0]?.id;
    if (target) this.act(target, "focus");
    else if (this.openBackgroundWindow) this.openBackgroundWindow();
    else if (this.mainClosed && this.options.openAppWindow) this.options.openAppWindow();
    else return false;
    return true;
  }

  focusMainWindow(windowId: string, event: string | null, detail: DesktopValue): boolean {
    const hostId = this.hostOf(windowId);
    const primary = this.primaryId();
    if (this.openHostWindow && hostId && primary && this.hostOf(primary) !== hostId) {
      this.openOnHost({ hostId, route: event ? { event, detail } : undefined });
      return true;
    }
    if (event) this.toPrimary(event, detail);
    return this.revealMainWindow();
  }

  act(windowId: string, action: WindowAction): void {
    if (this.others?.act(windowId, action)) return;
    const window = windows().find((entry) => entry.id === windowId);
    if (!window) return;
    const mode = window.state()?.mode;
    switch (action) {
      case "focus": window.focus(); return;
      case "hide": window.hide(); return;
      case "close": void this.closeWindow(window); return;
      case "minimize": window.minimize(); return;
      case "toggleMaximized": window.setMode(mode === "maximized" ? "normal" : "maximized"); return;
      case "toggleFullScreen":
        if (mode === "fullScreen") {
          window.setMode(this.modesBeforeFullScreen.get(windowId) ?? "normal");
        } else {
          this.modesBeforeFullScreen.set(windowId, mode === "maximized" ? mode : "normal");
          window.setMode("fullScreen");
        }
    }
  }

  keepBackgroundWindowAvailable(open: () => void): void {
    this.openBackgroundWindow = () => {
      this.openBackgroundWindow = null;
      open();
    };
    this.updateTray({ sessions: [], approvals: [], instanceName: "", usage: null });
  }

  startAutoUpdates(): void {
    if (this.autoUpdatesStarted) return;
    this.autoUpdatesStarted = true;
    this.updater.startAutoUpdates();
  }

  clearBackgroundWindowOpener(): void {
    this.openBackgroundWindow = null;
  }

  setRuntimeKey(windowId: string, runtimeKey: string): void {
    if (runtimeKey) this.runtimeKeys.set(windowId, runtimeKey);
    else this.runtimeKeys.delete(windowId);
  }

  windowClosed(windowId: string): void {
    this.runtimeKeys.delete(windowId);
    this.appMenu.setCloseTabTarget(windowId, false);
    this.modesBeforeFullScreen.delete(windowId);
    this.listeners.delete(windowId);
    this.uiReady.delete(windowId);
    this.takeWaiting((waiting) => waiting.windowId === windowId);
    if (windowId === MAIN) this.mainClosed = true;
    this.summaries.delete(windowId);
    const primary = this.primaryId();
    if (primary) this.others?.keepLastChatOf(primary); else this.links.windowsGone();
    const summary = this.summaries.get(primary ?? "");
    if (primary && summary) void this.windowSummary(primary, summary);
  }

  async windowSummary(windowId: string, summary: WindowSummary): Promise<void> {
    this.summaries.set(windowId, summary);
    if (!this.isPrimary(windowId)) return;
    this.updateTray(summary.snapshot);
    await this.setBadge(summary.badge);
  }

  canOpenAppWindow(): boolean {
    return Boolean(this.options.openAppWindow);
  }

  openAppWindow(): void {
    this.options.openAppWindow?.();
  }

  mainWindowLoaded(): void {
    this.mainClosed = false;
    this.links.mainWindowLoaded();
  }

  openLinks(urls: readonly string[]): void {
    this.links.open(urls);
  }

  takePendingSessionLinks(): SessionLinkTarget[] {
    return this.links.takeSessionLinks();
  }

  takePendingWorkflowRun(): WorkflowRunTarget | null {
    return this.links.takeWorkflowRun();
  }

  setCloseTabTarget(windowId: string, active: boolean): void {
    this.appMenu.setCloseTabTarget(windowId, active);
  }

  takePendingInstalls(type: "extensions" | "themes"): string[] {
    return this.links.takeInstalls(type);
  }

  async notify(windowId: string, payload: NotificationInput): Promise<void> {
    if ((payload.requireHidden ?? payload.require_hidden) && this.focusedId() !== null) return;
    await this.notifications.show(payload, payload.runtimeKey || this.runtimeKeys.get(windowId) || "");
  }

  setBadge(count: number): Promise<void> {
    return this.notifications.setBadge(count);
  }

  async clearSessionNotifications(sessionId: string): Promise<void> {
    this.server.removeHelperNotifications(sessionId);
    await this.notifications.clear(sessionId);
  }

  private openTrackerItem(target: TrackerItemTarget): void {
    this.pendingTrackerItem = { target, at: Date.now() };
    this.revealMainWindow();
    this.toPrimary("openchamber:tracker-item-waiting");
  }

  private async answerServer(method: ServerRequestMethod): Promise<DesktopValue> {
    if (method === "updater.restart") {
      await this.restart();
      return null;
    }
    const info = await this.updater.check(null);
    if (method === "updater.check") return info;
    const offer = updateOfferSchema.safeParse(info);
    if (!offer.success || !offer.data.available || offer.data.installBlocked) return info;
    await this.updater.download();
    return info;
  }

  windowRuntimeKey(windowId: string): string {
    return this.runtimeKeys.get(windowId) ?? "";
  }

  takePendingHostActions(): HostAction[] {
    return this.hostLinks.take();
  }

  takePendingTrackerItem(): TrackerItemTarget | null {
    const held = this.pendingTrackerItem;
    this.pendingTrackerItem = null;
    return held && Date.now() - held.at < 60_000 ? held.target : null;
  }

  private async openServerNotification(id: string): Promise<void> {
    const click = await this.server.takeNotificationClick(id).catch(() => null);
    const target = click ? trackerItemTarget(click.itemUrl, click.directory, "local") : null;
    if (target) this.openTrackerItem(target);
  }

  private pressNotification(id: string): void {
    const tracker = this.notifications.takeTracker(id);
    if (tracker) {
      this.openTrackerItem(tracker);
      return;
    }
    const link = id.slice(id.indexOf("|") + 1);
    this.notifications.pressed(id);
    if (link) this.openLinks([link]);
    else this.revealMainWindow();
  }

  async restart(): Promise<void> {
    if (this.link) {
      await this.link.call("desktop_restart", {});
      return;
    }
    const update = this.updater.hasDownloaded();
    await this.quit.prepare(update);
    if (update) {
      await this.updater.installAndRestart().catch((error) => { this.quit.installFailed(); throw error; });
    } else Application.restart();
  }

  get quitSignal(): AbortSignal {
    return this.quit.signal;
  }

  trackDownload<T>(download: Promise<T>): Promise<T> {
    return this.quit.trackDownload(download);
  }

  async flushForQuit(): Promise<void> {
    await this.quit.flush();
  }

  requestQuit(stopServer = false, confirm = true): Promise<boolean> {
    return this.quit.request(stopServer, confirm);
  }

  minimizeToTraySupported(): boolean {
    return this.platform !== "macos" && this.trayEnabled();
  }

  async setMinimizeToTray(enabled: boolean): Promise<SupportedSetting> {
    if (!this.minimizeToTraySupported()) return { supported: false, enabled: false };
    this.minimizeToTray = await writeFlag("minimizeToTray", enabled);
    return { supported: true, enabled };
  }

  minimizeToTrayStatus(): SupportedSetting {
    const supported = this.minimizeToTraySupported();
    return { supported, enabled: supported && this.minimizeToTray === true };
  }

  private readTraySetting(): Promise<boolean> {
    this.traySetting ??= readFlag("minimizeToTray")
      .then((enabled) => this.minimizeToTray ??= enabled)
      .catch((error: Error) => {
        this.traySetting = null;
        console.warn("[desktop] could not read minimize-to-tray:", error);
        return false;
      });
    return this.traySetting;
  }

  closeWindow(window: WindowRef): Promise<void> {
    const closing = this.closingWindows.get(window.id);
    if (closing) return closing;
    const operation = this.finishWindowClose(window).finally(() => this.closingWindows.delete(window.id));
    this.closingWindows.set(window.id, operation);
    return operation;
  }

  private async finishWindowClose(window: WindowRef): Promise<void> {
    if (window.id === MAIN) {
      if (this.minimizeToTraySupported() && this.minimizeToTray === undefined) await this.readTraySetting();
      await flushDesktopState().catch((error) => console.warn("[desktop] could not flush desktop state:", error));
      if (!this.quit.preparing) {
        if (this.hotkeys.hideMainOnClose()) return;
        if (this.minimizeToTrayStatus().enabled) {
          if (!this.tray) {
            try {
              this.updateTray({ sessions: [], approvals: [], instanceName: "", usage: null });
            } catch (error) {
              this.tray = null;
              console.warn("[desktop] could not show the tray:", error);
            }
          }
          if (this.tray) {
            window.hide();
            return;
          }
        }
      }
    }
    window.close();
  }

  trayEnabled(): boolean {
    return this.options.tray !== false;
  }

  updateTray(snapshot: TraySnapshot): void {
    if (!this.trayEnabled()) return;
    if (!this.tray) {
      this.tray = new TrayController(this.platform, (action) => this.runTrayAction(action), this.options.trayMiniChat !== false);
      this.tray.setLocale(this.trayLocale);
    }
    this.tray.update(snapshot);
  }

  setTrayLocale(locale: string): void {
    this.trayLocale = locale;
    this.tray?.setLocale(locale);
  }

  uiListens(windowId: string): void {
    this.uiReady.add(windowId);
    const primary = this.isPrimary(windowId);
    for (const { hostId, event, detail } of this.takeWaiting((waiting) => waiting.windowId === undefined ? primary : waiting.windowId === windowId)) {
      if (hostId === undefined || this.hostOf(windowId) === hostId) this.emit(windowId, event, detail);
    }
    if (!primary) return;
    for (const action of this.deferredTrayActions.splice(0)) this.runTrayAction(action);
  }

  private takeWaiting(matches: (waiting: { windowId?: string }) => boolean) {
    const taken = this.waitingForWindow.filter(matches);
    this.waitingForWindow.splice(0, Infinity, ...this.waitingForWindow.filter((waiting) => !matches(waiting)));
    return taken;
  }

  runTrayAction(action: TrayAction): void {
    const needsUi = action.type === "respond-permission" || action.type === "new-session" || action.type === "new-mini-chat";
    if (needsUi && !this.uiReady.has(this.primaryId() ?? MAIN)) {
      this.deferredTrayActions.push(action);
      this.revealMainWindow();
      return;
    }
    switch (action.type) {
      case "quit":
        void this.requestQuit();
        return;
      case "hide-main-window": {
        const primary = this.primaryId();
        if (primary) this.act(primary, "hide");
        return;
      }
      case "toggle-main-window": {
        const main = this.mainWindow();
        const state = main?.state();
        if (main && state?.visible && !state.minimized) main.hide();
        else this.revealMainWindow();
        return;
      }
      case "show-main-window":
        this.revealMainWindow();
        return;
      case "respond-permission":
        this.revealMainWindow();
        this.toPrimary("openchamber:tray-action", action);
        return;
      case "new-mini-chat":
        this.appMenu.showMiniChat();
        return;
      case "focus-session":
        if (action.sessionId && this.others?.isMiniChat(this.lastFocused)) {
          this.act(this.lastFocused, "focus");
          this.emit(this.lastFocused, "openchamber:open-session", { sessionId: action.sessionId, directory: action.directory });
          return;
        }
        if (action.sessionId) this.toPrimary("openchamber:open-session", { sessionId: action.sessionId, directory: action.directory });
        this.revealMainWindow();
        return;
      case "new-session":
        this.revealMainWindow();
        this.toPrimary("openchamber:open-draft-session", { directory: "", projectId: "" });
    }
  }

  setMenuShortcuts(next: MenuShortcuts): void {
    this.appMenu.setShortcuts(next);
  }

  setMenuOffer(offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] }): void {
    this.appMenu.setOffer(offer);
  }

  setMenuLocale(locale: string): void {
    this.appMenu.setLocale(locale);
  }

  menu(locale: string = this.appMenu.locale): MenuItem[] {
    return this.appMenu.items(locale);
  }
}
