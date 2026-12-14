import { appInfo, Notifications, UrlScheme, openUrl } from "nsh";
import { AlertDialog } from "nsh/base";
import { BrowserNative, DesktopHosts, DesktopNative, DesktopOpenIn, DesktopSsh, KeepAwake } from "openchamber-native";
import { Application, Menu, focusedWindow, windows } from "nsh/desktop";
import type { MenuItem, WindowRef } from "nsh/desktop";
import { z } from "zod";

import { externalUrl } from "./external-url";
import {
  INSTALL_LINK_TYPES,
  NOTIFICATION_LINK_TYPE,
  type DeepLink,
  installLinkEvent,
  installLinkUrl,
  linksFromLaunchArgs,
  parseDeepLink,
  readDeepLinkQueryParam,
  runtimeKeyForDeepLinkHost,
  sessionDeepLinkTarget,
  sessionLinkForNotification,
  type SessionLinkTarget,
  type WorkflowRunTarget,
  workflowRunLink,
  workflowRunLinkTarget,
  deepLinkScheme,
  setDeepLinkScheme,
} from "./links";
import { applicationMenu, normalizeMenuLocale, type MenuShortcuts } from "./menu";
import type { MenuLocale } from "./menu-labels.generated";
import { TrayController, type TrayAction, type TraySnapshot } from "./tray";
import { browserAuthRequestSchema, browserOpenTabSchema } from "./browser";
import { pairingPrompt, parsePairingLink } from "./pairing-link";
import { DesktopHotkeys, type MiniChatTarget } from "./hotkeys";
import { IdleUpdateQueue, type UpdateIdleState } from "./idle-update";
import { desktopCleanupDeadline, flushDesktopState } from "./persistence";
import { DesktopServerLink, type ServerRequestMethod } from "./server";
import { readFlag, writeFlag } from "./settings";
import { DesktopUpdater } from "./updater";

export type DesktopPlatform = "macos" | "windows" | "linux";

export type DesktopValue = null | boolean | number | string | Uint8Array | readonly DesktopValue[] | { readonly [key: string]: DesktopValue | undefined };

export type DesktopEvent = { payload?: DesktopValue };

export type DesktopShellOptions = {
  platform: DesktopPlatform;
  dispatch?: (windowId: string, event: string, detail: DesktopValue | undefined) => void;
  openAppWindow?: () => void;
  openMiniChat?: (target: MiniChatTarget) => void;
  readUpdateIdle?: () => Promise<UpdateIdleState>;
  showIdleUpdateCountdown?: (seconds: number | null) => void;
  openContextWindow?: (ownerId: string) => void;
  openHostWindow?: (target: HostWindowTarget) => void;
  sessionLinkFallbackMs?: number | null;
  tray?: boolean;
  trayMiniChat?: boolean;
  deepLinkScheme?: string;
  deferAutoUpdates?: boolean;
};

type Listener = (event: DesktopEvent) => void;

const updateOfferSchema = z.looseObject({ available: z.boolean(), installBlocked: z.string().optional() });

export type HostAction = { type: "pairing"; link: string } | { type: "host"; hostId: string };

const hostsSchema = z.looseObject({ hosts: z.array(z.looseObject({ id: z.string() })).catch([]) });
const REMOTE_MACHINES_REFUSAL = "Your organization's policy turns off other machines on this computer. An administrator can allow them with \"remoteMachines\": true in the policy file.";

export type TrackerItemTarget = { url: string; directory: string | null; runtimeKey: string };

function trackerItemTarget(itemUrl: string, directory: string | null, runtimeKey: string): TrackerItemTarget | null {
  const parsed = z.url({ protocol: /^https?$/ }).safeParse(itemUrl.trim());
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  if (url.username || url.password) return null;
  return { url: url.href, directory: directory?.trim() || null, runtimeKey };
}

export type HostWindowTarget = {
  hostId?: string;
  url?: string;
  sessionId?: string;
  messageId?: string;
  workflowRun?: { runId: string; directory: string };
  trackerItem?: { url: string; directory?: string };
};

export type SupportedSetting = { supported: boolean; enabled: boolean };
export type KeepAwakeStatus = SupportedSetting & { active: boolean };

const MAIN = "main";
const BROWSER_SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const jsonValue = z.json();
const NOTIFICATION_DEDUPE_MS = 5000;

const optionalText = z.string().trim().optional().catch(undefined);

const notificationSchema = z.object({
  title: optionalText,
  body: z.string().optional().catch(undefined),
  sessionId: optionalText,
  runtimeKey: optionalText,
  messageId: optionalText,
  tag: optionalText,
  kind: optionalText,
  workflowRunId: optionalText,
  directory: optionalText,
  itemUrl: optionalText,
  requireHidden: z.boolean().optional().catch(undefined),
  require_hidden: z.boolean().optional().catch(undefined),
});

export const notificationInputSchema = z.looseObject({ payload: z.unknown().optional() }).catch({}).transform((input) => {
  const nested = z.looseObject({}).safeParse(input.payload);
  return notificationSchema.parse(nested.success ? { ...input, ...nested.data } : input);
});

export type NotificationInput = z.infer<typeof notificationInputSchema>;

export class DesktopShell {
  readonly platform: DesktopPlatform;
  private readonly options: DesktopShellOptions;
  private readonly listeners = new Map<string, Map<string, Set<Listener>>>();
  private readonly runtimeKeys = new Map<string, string>();
  private readonly pendingLinks: DeepLink[] = [];
  private sessionLinksAsked = false;
  private sessionLinkTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly notificationClaims = new Map<string, number>();
  private readonly notificationsBySession = new Map<string, string[]>();
  private notificationSerial = 0;
  private badge = 0;
  private menuLocale: MenuLocale = "en";
  private menuShortcuts: MenuShortcuts = {};
  private menuOffer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] } | null = null;
  private menuInstalled = false;
  private readonly stops: (() => void)[] = [];
  private pendingWorkflowRun: { target: WorkflowRunTarget; at: number } | null = null;
  private pendingTrackerItem: { target: TrackerItemTarget; at: number } | null = null;
  private readonly pendingHostActions: HostAction[] = [];
  private readonly trackerByNotification = new Map<string, TrackerItemTarget>();
  private readonly closeTabTargets = new Set<string>();
  private readonly modesBeforeFullScreen = new Map<string, "normal" | "maximized">();
  readonly hotkeys: DesktopHotkeys;
  readonly idleUpdate: IdleUpdateQueue;
  readonly server: DesktopServerLink;
  private tray: TrayController | null = null;
  private trayLocale = "en";
  readonly updater = new DesktopUpdater({
    progress: (detail) => this.emitAll("openchamber:update-progress", detail),
    downloaded: (version) => this.emitAll("openchamber:update-downloaded", { version }),
  });
  private trayListening = false;
  private minimizeToTray: boolean | undefined;
  private traySetting: Promise<boolean> | null = null;
  private readonly closingWindows = new Map<string, Promise<void>>();
  private quitRequest: Promise<boolean> | null = null;
  private quitPreparation: Promise<void> | null = null;
  private readonly quitting = new AbortController();
  private readonly downloads = new Set<Promise<unknown>>();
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
    );
    this.idleUpdate = new IdleUpdateQueue({
      readIdle: options.readUpdateIdle ?? (() => this.server.updateIdle()),
      onChange: (snapshot) => this.emitAll("openchamber:idle-update", snapshot),
      showCountdown: options.showIdleUpdateCountdown ?? (() => undefined),
      install: async () => {
        await this.prepareForQuit(true);
        await this.updater.installAndRestart();
      },
    });
    this.hotkeys = new DesktopHotkeys({ mainWindow: () => this.mainWindow(), openMiniChat: options.openMiniChat ?? null });
  }

  get openMiniChat() {
    return this.options.openMiniChat ?? null;
  }

  get openContextWindow() {
    return this.options.openContextWindow ?? null;
  }

  get openHostWindow() {
    return this.options.openHostWindow ?? null;
  }


  start(): () => void {
    this.stops.push(UrlScheme.on("open", ({ url }) => this.openLinks([url])));
    this.stops.push(Notifications.on("press", ({ id }) => this.pressNotification(id)));
    this.stops.push(Application.on("secondInstance", ({ args }) => {
      if (linksFromLaunchArgs(args).length === 0) this.revealMainWindow();
    }));
    this.stops.push(Application.on("reopen", () => {
      this.revealMainWindow();
    }));
    if (!this.options.deferAutoUpdates) this.startAutoUpdates();
    if (this.platform !== "macos" && !appInfo().development) {
      void this.server.reconcileLoginItem().catch((error) => console.warn("[desktop] could not reconcile login item:", error));
    }
    this.stops.push(Application.on("quitRequest", () => { void this.requestQuit(); }));
    this.stops.push(Application.on("quit", () => this.prepareForQuit(this.updater.hasDownloaded())));
    if (this.platform !== "macos") {
      Application.setQuitMode("explicit");
      this.stops.push(Application.on("lastWindowClosed", () => { void this.requestQuit(false, false); }));
    }
    if (BrowserNative.engineDrafts()) {
      void this.relayBrowserSignIns();
      void this.relayBrowserTabs();
      void BrowserNative.restrictSpacePreviews().catch((error: Error) => console.warn(`[desktop] space previews: ${error.message}`));
    }
    void this.hotkeys.apply();
    void readFlag("keepAwake").then((enabled) => {
      if (enabled && !this.quitSignal.aborted) KeepAwake.set(true);
    });
    if (this.minimizeToTraySupported()) void this.readTraySetting();
    return () => {
      KeepAwake.set(false);
      this.hotkeys.dispose();
      this.idleUpdate.stop();
      for (const stop of this.stops.splice(0)) stop();
      this.tray?.dispose();
      if (this.sessionLinkTimer) clearTimeout(this.sessionLinkTimer);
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
  }

  mainWindow(): WindowRef | null {
    return windows().find((window) => window.id === MAIN) ?? null;
  }

  revealMainWindow(): WindowRef | null {
    const target = this.mainWindow() ?? windows()[0] ?? null;
    if (target) target.focus();
    else this.openBackgroundWindow?.();
    return target;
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
    this.closeTabTargets.delete(windowId);
    this.modesBeforeFullScreen.delete(windowId);
    this.listeners.delete(windowId);
  }

  canOpenAppWindow(): boolean {
    return Boolean(this.options.openAppWindow);
  }

  openAppWindow(): void {
    this.options.openAppWindow?.();
  }

  mainWindowLoaded(): void {
    if (this.sessionLinksAsked || this.sessionLinkTimer || this.options.sessionLinkFallbackMs === null) return;
    this.sessionLinkTimer = setTimeout(() => {
      this.sessionLinkTimer = null;
      this.sessionLinksAsked = true;
      this.flushPendingLinks();
    }, this.options.sessionLinkFallbackMs ?? 10_000);
  }

  openLinks(urls: readonly string[]): void {
    for (const raw of urls) {
      const link = parseDeepLink(raw);
      if (!link) continue;
      const waitsForUi = link.type === "session" || INSTALL_LINK_TYPES.has(link.type);
      if (this.mainWindow() && (!waitsForUi || this.sessionLinksAsked)) this.dispatchLink(link);
      else this.pendingLinks.push(link);
    }
    if (!this.mainWindow()) this.revealMainWindow();
  }

  takePendingSessionLinks(): SessionLinkTarget[] {
    if (this.sessionLinkTimer) clearTimeout(this.sessionLinkTimer);
    this.sessionLinkTimer = null;
    this.sessionLinksAsked = true;
    const taken = this.takePending((link) => link.type === "session" && Boolean(link.value)).map(sessionDeepLinkTarget);
    this.flushPendingLinks();
    return taken;
  }

  takePendingWorkflowRun(): WorkflowRunTarget | null {
    const held = this.pendingWorkflowRun;
    this.pendingWorkflowRun = null;
    return held && Date.now() - held.at < 60_000 ? held.target : null;
  }

  setCloseTabTarget(windowId: string, active: boolean): void {
    if (active) this.closeTabTargets.add(windowId);
    else this.closeTabTargets.delete(windowId);
  }

  takePendingInstalls(type: "extensions" | "themes"): string[] {
    return this.takePending((link) => link.type === type).flatMap((link) => installLinkUrl(link) ?? []);
  }

  private takePending(matches: (link: DeepLink) => boolean): DeepLink[] {
    const taken = this.pendingLinks.filter(matches);
    const kept = this.pendingLinks.filter((link) => !matches(link));
    this.pendingLinks.splice(0, this.pendingLinks.length, ...kept);
    return taken;
  }

  private flushPendingLinks(): void {
    for (const link of this.pendingLinks.splice(0)) this.dispatchLink(link);
  }

  private dispatchLink(link: DeepLink): void {
    if (link.type === "focus") {
      this.revealMainWindow();
      this.emitAll("openchamber:deep-link-focus", { reason: link.value || null });
      return;
    }
    if (link.type === "session" && link.value) {
      this.revealMainWindow();
      this.emit(MAIN, "openchamber:open-session", sessionDeepLinkTarget(link));
      return;
    }
    if (link.type === NOTIFICATION_LINK_TYPE) {
      const sessionId = readDeepLinkQueryParam(link.raw, "session");
      this.revealMainWindow();
      if (sessionId) {
        this.openLinks([sessionLinkForNotification({
          sessionId,
          runtimeKey: runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, "host")),
          messageId: readDeepLinkQueryParam(link.raw, "message"),
        })]);
      } else if (link.value) {
        void this.openServerNotification(link.value);
      }
      return;
    }
    if ((link.type === "connect" || link.type === "host") && !DesktopNative.unproven()) {
      console.warn(`[desktop] ${deepLinkScheme()}://${link.type} links are held until their proof`);
      return;
    }
    if (link.type === "connect") {
      void this.confirmPairing(link.raw);
      return;
    }
    if (link.type === "host" && link.value) {
      this.queueHostSwitch(link.value.trim());
      return;
    }
    if (link.type === "workflow-run") {
      const target = workflowRunLinkTarget(link);
      if (!target) return;
      this.pendingWorkflowRun = { target, at: Date.now() };
      this.revealMainWindow();
      this.emit(MAIN, "openchamber:workflow-run-waiting");
      return;
    }
    if (INSTALL_LINK_TYPES.has(link.type)) {
      const url = installLinkUrl(link);
      if (!url) return;
      this.revealMainWindow();
      this.emit(MAIN, installLinkEvent(link.type), { url });
      return;
    }
    console.warn(`[desktop] deep link not handled in this build: ${link.type}`);
  }

  async notify(windowId: string, payload: NotificationInput): Promise<void> {
    if ((payload.requireHidden ?? payload.require_hidden) && focusedWindow() !== null) return;
    if (!this.claimNotification(payload)) return;
    const sessionId = payload.sessionId ?? "";
    const runtimeKey = payload.runtimeKey || this.runtimeKeys.get(windowId) || "";
    this.notificationSerial += 1;
    const workflowRunId = payload.workflowRunId ?? "";
    const directory = payload.directory ?? "";
    const link = sessionId
      ? sessionLinkForNotification({ sessionId, runtimeKey, messageId: payload.messageId })
      : workflowRunId && directory ? workflowRunLink({ runId: workflowRunId, directory, runtimeKey }) : "";
    const id = `${this.notificationSerial}|${link}`;
    const tracker = sessionId ? null : trackerItemTarget(payload.itemUrl ?? "", directory || null, runtimeKey || "local");
    if (tracker) {
      this.trackerByNotification.set(id, tracker);
      for (const key of [...this.trackerByNotification.keys()].slice(0, -50)) this.trackerByNotification.delete(key);
    }
    const shown = await Notifications.show({ id, title: payload.title || "OpenChamber", body: payload.body ?? "", silent: false });
    if (shown && sessionId) this.notificationsBySession.set(sessionId, [...(this.notificationsBySession.get(sessionId) ?? []), id]);
  }

  async setBadge(count: number): Promise<void> {
    if (count === this.badge) return;
    this.badge = count;
    await Notifications.setBadge(count);
  }

  async clearSessionNotifications(sessionId: string): Promise<void> {
    this.server.removeHelperNotifications(sessionId);
    const ids = this.notificationsBySession.get(sessionId);
    if (!ids) return;
    this.notificationsBySession.delete(sessionId);
    await Promise.all(ids.map((id) => Notifications.close(id)));
  }

  private openTrackerItem(target: TrackerItemTarget): void {
    this.pendingTrackerItem = { target, at: Date.now() };
    this.revealMainWindow();
    this.emit(MAIN, "openchamber:tracker-item-waiting");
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

  private async confirmPairing(raw: string): Promise<void> {
    const pairing = parsePairingLink(raw);
    if (!pairing) {
      console.warn("[desktop] invalid connect link");
      return;
    }
    if (DesktopHosts.remoteMachinesBlocked()) {
      await AlertDialog.show({ title: "Other machines are turned off", description: REMOTE_MACHINES_REFUSAL, actions: [{ id: "ok", label: "OK" }] });
      return;
    }
    this.revealMainWindow();
    const prompt = pairingPrompt(this.menuLocale, pairing);
    const answer = await AlertDialog.show({
      title: prompt.title,
      description: prompt.description,
      actions: [
        { id: "cancel", label: prompt.cancel, role: "cancel" },
        { id: "connect", label: prompt.confirm, role: "destructive" },
      ],
      closeOnEscape: true,
    });
    if (answer.action !== "connect" || DesktopHosts.remoteMachinesBlocked()) return;
    this.queueHostAction({ type: "pairing", link: raw.trim() });
  }

  private queueHostSwitch(hostId: string): void {
    if (!hostId || hostId === "local" || DesktopHosts.remoteMachinesBlocked()) return;
    const saved = hostsSchema.safeParse(JSON.parse(DesktopHosts.get()));
    if (!saved.success || !saved.data.hosts.some((host) => host.id === hostId)) {
      console.warn("[desktop] host link to a machine that is not saved");
      return;
    }
    this.revealMainWindow();
    this.queueHostAction({ type: "host", hostId });
  }

  private queueHostAction(action: HostAction): void {
    this.pendingHostActions.push(action);
    if (this.pendingHostActions.length > 8) this.pendingHostActions.shift();
    this.emit(MAIN, "openchamber:host-actions-ready");
  }

  windowRuntimeKey(windowId: string): string {
    return this.runtimeKeys.get(windowId) ?? "";
  }

  takePendingHostActions(): HostAction[] {
    const taken = this.pendingHostActions.splice(0);
    return DesktopHosts.remoteMachinesBlocked() ? [] : taken;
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
    const tracker = this.trackerByNotification.get(id);
    if (tracker) {
      this.trackerByNotification.delete(id);
      this.openTrackerItem(tracker);
      return;
    }
    const link = id.slice(id.indexOf("|") + 1);
    for (const [sessionId, ids] of this.notificationsBySession) {
      const left = ids.filter((entry) => entry !== id);
      if (left.length) this.notificationsBySession.set(sessionId, left);
      else this.notificationsBySession.delete(sessionId);
    }
    if (link) this.openLinks([link]);
    else this.revealMainWindow();
  }

  private claimNotification(payload: NotificationInput): boolean {
    const key = payload.tag || [payload.sessionId, payload.kind, payload.title, payload.body?.trim()].filter(Boolean).join("|");
    if (!key) return true;
    const now = Date.now();
    for (const [claimKey, at] of this.notificationClaims) {
      if (now - at > NOTIFICATION_DEDUPE_MS) this.notificationClaims.delete(claimKey);
    }
    if (now - (this.notificationClaims.get(key) ?? 0) < NOTIFICATION_DEDUPE_MS) return false;
    this.notificationClaims.set(key, now);
    return true;
  }

  async restart(): Promise<void> {
    const update = this.updater.hasDownloaded();
    await this.prepareForQuit(update);
    if (update) {
      await this.updater.installAndRestart();
    } else Application.restart();
  }

  get quitSignal(): AbortSignal {
    return this.quitting.signal;
  }

  trackDownload<T>(download: Promise<T>): Promise<T> {
    this.downloads.add(download);
    return download.finally(() => this.downloads.delete(download));
  }

  private prepareForQuit(updatePending: boolean): Promise<void> {
    this.quitPreparation ??= Promise.resolve().then(async () => {
      this.idleUpdate.stop();
      this.hotkeys.dispose();
      this.quitting.abort();
      try {
        KeepAwake.set(false);
      } catch (error) {
        console.warn("[desktop] could not release keep-awake:", error);
      }
      await flushDesktopState().catch((error) => console.warn("[desktop] could not flush desktop state:", error));
      await Promise.allSettled([
        desktopCleanupDeadline(Promise.allSettled(this.downloads)),
        this.server.end(updatePending),
        DesktopSsh.shutdownAll(),
      ]);
    });
    return this.quitPreparation;
  }

  requestQuit(stopServer = false, confirm = true): Promise<boolean> {
    if (this.quitPreparation || this.quitRequest) return Promise.resolve(false);
    this.quitRequest = this.confirmQuit(stopServer, confirm).finally(() => { this.quitRequest = null; });
    return this.quitRequest;
  }

  private async confirmQuit(stopServer: boolean, confirm: boolean): Promise<boolean> {
    const updatePending = this.updater.hasDownloaded();
    try {
      const risk = confirm && (stopServer || this.platform === "macos")
        ? await this.server.quitRisk(stopServer, updatePending)
        : null;
      if (risk) {
        this.revealMainWindow();
        const answer = await AlertDialog.show({
          title: "Quit OpenChamber?",
          description: risk,
          actions: [
            { id: "cancel", label: "Cancel", role: "cancel" },
            { id: "quit", label: "Quit", role: "destructive" },
          ],
          closeOnEscape: true,
        });
        if (answer.action !== "quit") {
          Application.cancelQuitRequest();
          return false;
        }
      }
    } catch (error) {
      Application.cancelQuitRequest();
      console.warn("[desktop] could not confirm quit:", error);
      return false;
    }
    if (stopServer) this.server.stopOnQuit();
    try {
      await this.prepareForQuit(this.updater.hasDownloaded());
    } finally {
      Application.quit();
    }
    return true;
  }

  async keepAwake(): Promise<KeepAwakeStatus> {
    const state = KeepAwake.state();
    return { supported: state.supported, enabled: await readFlag("keepAwake"), active: state.active };
  }

  async setKeepAwake(enabled: boolean): Promise<KeepAwakeStatus> {
    await writeFlag("keepAwake", enabled);
    const state = KeepAwake.set(enabled);
    return { supported: state.supported, enabled, active: state.active };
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
      if (!this.quitPreparation) {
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

  private appsRefresh: Promise<void> | null = null;

  refreshInstalledApps(apps: readonly string[]): void {
    this.appsRefresh ??= DesktopOpenIn.refreshApps(JSON.stringify(apps))
      .then((found) => this.emitAll("openchamber:installed-apps-updated", jsonValue.parse(JSON.parse(found))))
      .catch((error: Error) => console.warn(`[desktop] app discovery failed: ${error.message}`))
      .finally(() => {
        this.appsRefresh = null;
      });
  }

  private async relayBrowserTabs(): Promise<void> {
    for (;;) {
      const request = browserOpenTabSchema.safeParse(JSON.parse(await BrowserNative.nextOpenTabRequest()));
      if (request.success) this.emitAll("openchamber:browser-panel-open-tab", request.data);
    }
  }

  private async relayBrowserSignIns(): Promise<void> {
    for (;;) {
      const request = browserAuthRequestSchema.safeParse(JSON.parse(await BrowserNative.nextAuthRequest()));
      if (!request.success) continue;
      this.emitAll("openchamber:browser-panel-auth-request", request.data);
      const { requestId } = request.data;
      setTimeout(() => void BrowserNative.respondAuth(requestId, null, null).catch(() => false), BROWSER_SIGN_IN_TIMEOUT_MS);
    }
  }

  watchSsh(id: string): void {
    let last = "";
    let polls = 0;
    const statusSchema = z.array(z.looseObject({ phase: z.string() }));
    const tick = () => {
      polls += 1;
      const list = statusSchema.safeParse(JSON.parse(DesktopSsh.status(id)));
      const status = list.success ? list.data[0] : undefined;
      if (status) {
        const key = JSON.stringify({ ...status, updatedAtMs: 0 });
        if (key !== last) {
          last = key;
          this.emitAll("openchamber:ssh-instance-status", jsonValue.parse(status));
        }
        if (status.phase === "error" || status.phase === "idle" || polls > 1200) return;
      }
      setTimeout(tick, status?.phase === "ready" ? 10_000 : 1_000);
    };
    tick();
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

  trayActionsReady(): void {
    this.trayListening = true;
    for (const action of this.deferredTrayActions.splice(0)) this.runTrayAction(action);
  }

  runTrayAction(action: TrayAction): void {
    const needsUi = action.type === "respond-permission" || action.type === "new-session" || action.type === "new-mini-chat";
    if (needsUi && !this.trayListening) {
      this.deferredTrayActions.push(action);
      this.revealMainWindow();
      return;
    }
    switch (action.type) {
      case "quit":
        void this.requestQuit();
        return;
      case "hide-main-window":
        this.mainWindow()?.hide();
        return;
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
        this.emit(MAIN, "openchamber:tray-action", action);
        return;
      case "new-mini-chat":
        this.emit(this.menuTarget()?.id ?? MAIN, "openchamber:open-mini-chat");
        return;
      case "focus-session":
        if (action.sessionId) this.emit(MAIN, "openchamber:open-session", { sessionId: action.sessionId, directory: action.directory });
        this.revealMainWindow();
        return;
      case "new-session":
        this.revealMainWindow();
        this.emit(MAIN, "openchamber:open-draft-session", { directory: "", projectId: "" });
    }
  }

  setMenuShortcuts(next: MenuShortcuts): void {
    const changed = JSON.stringify(next) !== JSON.stringify(this.menuShortcuts);
    this.menuShortcuts = next;
    if (changed || !this.menuInstalled) this.installMenu();
  }

  setMenuOffer(offer: { offered: ReadonlySet<string>; appItems: readonly MenuItem[] }): void {
    this.menuOffer = offer;
    if (this.menuInstalled) this.installMenu();
  }

  setMenuLocale(locale: string): void {
    this.menuLocale = normalizeMenuLocale(locale);
    if (this.menuInstalled) this.installMenu();
  }

  menu(locale: string = this.menuLocale): MenuItem[] {
    return applicationMenu({
      platform: this.platform,
      locale,
      shortcuts: this.menuShortcuts,
      offered: this.menuOffer?.offered,
      appItems: this.menuOffer?.appItems,
      handlers: {
        action: (action) => this.menuAction(action),
        checkForUpdates: () => this.emitAll("openchamber:check-for-updates"),
        openMiniChat: () => (this.options.openMiniChat ? this.options.openMiniChat({ directory: "" }) : this.emit(this.menuTarget()?.id ?? MAIN, "openchamber:open-mini-chat")),
        newWindow: () => this.openAppWindow(),
        closeTabOrWindow: () => {
          const target = this.menuTarget();
          if (target && this.closeTabTargets.has(target.id)) this.emit(target.id, "openchamber:close-tab");
          else if (target) void this.closeWindow(target);
        },
        linuxWindow: this.platform === "linux" ? {
          minimize: () => this.menuTarget()?.minimize(),
          toggleMaximized: () => {
            const target = this.menuTarget();
            if (target) target.setMode(target.state()?.mode === "maximized" ? "normal" : "maximized");
          },
          toggleFullScreen: () => {
            const target = this.menuTarget();
            if (!target) return;
            const mode = target.state()?.mode;
            if (mode === "fullScreen") {
              target.setMode(this.modesBeforeFullScreen.get(target.id) ?? "normal");
            } else {
              this.modesBeforeFullScreen.set(target.id, mode === "maximized" ? mode : "normal");
              target.setMode("fullScreen");
            }
          },
        } : undefined,
        restart: () => void this.restart(),
        openExternal: (url) => void openUrl(externalUrl(url)),
      },
    });
  }

  private installMenu(): void {
    this.menuInstalled = true;
    Menu.setApplicationMenu(this.menu());
  }

  private menuTarget(): WindowRef | null {
    return focusedWindow() ?? this.mainWindow() ?? windows()[0] ?? null;
  }

  private menuAction(action: string): void {
    const target = this.menuTarget()?.id ?? MAIN;
    if (action === "zoom-in" || action === "zoom-out" || action === "zoom-reset") {
      this.emit(target, "openchamber:zoom", action);
      return;
    }
    this.emit(target, "openchamber:menu-action", action);
  }
}
