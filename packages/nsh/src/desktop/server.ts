import { appInfo } from "nsh";
import { Application, windows } from "nsh/desktop";
import { DesktopServer } from "openchamber-native";
import { z } from "zod";

import type { UpdateIdleState } from "./idle-update";
import type { DesktopValue } from "./shell";
import { quitRiskMessage } from "./quit-risk";

const startedSchema = z.object({ port: z.number().int().min(1).max(65535), warm: z.boolean() });
const stateSchema = z.object({ phase: z.string(), portChanged: z.boolean(), revision: z.string() });
const idleSchema = z.enum(["idle", "busy", "unknown"]).catch("unknown");
const statusSchema = z.json();
const notificationsSchema = z.array(statusSchema);
const requestsSchema = z.array(z.object({ token: z.string(), method: z.enum(["updater.check", "updater.install", "updater.restart"]) }));
export type ServerRequestMethod = z.infer<typeof requestsSchema>[number]["method"];
const clickSchema = z.object({ itemUrl: z.string(), directory: z.string().nullable().catch(null) }).nullable().catch(null);
type ServerNotification = z.infer<typeof statusSchema>;

export type LocalServer = { url: string; warm: boolean };

export class DesktopServerLink {
  private local: Promise<LocalServer> | null = null;
  private announceStarted: (started: { local: Promise<LocalServer> }) => void = () => undefined;
  private readonly started = new Promise<{ local: Promise<LocalServer> }>((resolve) => {
    this.announceStarted = resolve;
  });
  private watching = false;
  private stopping: Promise<void> | null = null;
  private lastQuitRisk: string | null = null;
  private readonly onPortChanged: () => void;
  private readonly onNotification: (payload: ServerNotification) => void;
  private readonly onRequest: (method: ServerRequestMethod) => Promise<DesktopValue>;

  constructor(
    onPortChanged: () => void,
    onNotification: (payload: ServerNotification) => void,
    onRequest: (method: ServerRequestMethod) => Promise<DesktopValue>,
  ) {
    this.onPortChanged = onPortChanged;
    this.onNotification = onNotification;
    this.onRequest = onRequest;
  }

  supported(): boolean {
    return DesktopServer.supported();
  }

  start(options: { realOpencodeData?: boolean } = {}): Promise<LocalServer> {
    this.local ??= DesktopServer.start(!appInfo().development, appInfo().version ?? "", options.realOpencodeData ?? false).then((raw) => {
      const started = startedSchema.parse(JSON.parse(raw));
      void this.watch();
      void this.pushFocus();
      return { url: `http://127.0.0.1:${started.port}`, warm: started.warm };
    });
    this.announceStarted({ local: this.local });
    return this.local;
  }

  async quitRisk(stopServer: boolean, updatePending: boolean): Promise<string | null> {
    if (!this.local || (!stopServer && !updatePending && DesktopServer.keepsRunningAfterQuit())) return null;
    try {
      this.lastQuitRisk = quitRiskMessage(await DesktopServer.quitRiskStatus());
    } catch (error) {
      console.warn("[desktop] could not refresh quit risk:", error);
    }
    return this.lastQuitRisk;
  }

  end(updatePending: boolean): Promise<void> {
    if (!this.local) return Promise.resolve();
    this.stopping ??= DesktopServer.end(updatePending)
      .then(() => undefined)
      .catch((error: Error) => console.warn(`[desktop] the server did not stop: ${error.message}`));
    return this.stopping;
  }

  async status() {
    return statusSchema.parse(JSON.parse(await DesktopServer.serviceStatus()));
  }

  async setKeepRunning(enabled: boolean) {
    const launchAtLogin = await this.launchAtLogin();
    const keepRunning = DesktopServer.setKeepRunning(enabled);
    if (launchAtLogin) await this.setLaunchAtLogin(true);
    return { keepRunning };
  }

  async launchAtLogin(): Promise<boolean> {
    return (await DesktopServer.loginAgentEnabled()) || (await Application.launchAtLogin());
  }

  async reconcileLoginItem(): Promise<void> {
    if (await Application.launchAtLogin()) await Application.setLaunchAtLogin(true);
  }

  canDetach(): boolean {
    const state = stateSchema.safeParse(JSON.parse(DesktopServer.state()));
    return this.local !== null && state.success && state.data.phase === "ready" && DesktopServer.keepsRunningAfterQuit();
  }

  async setLaunchAtLogin(enabled: boolean): Promise<boolean> {
    if (!enabled) {
      await DesktopServer.setLoginAgent(false);
      await Application.setLaunchAtLogin(false);
      return this.launchAtLogin();
    }
    const agent = this.local && await DesktopServer.setLoginAgent(true);
    if (agent) {
      await Application.setLaunchAtLogin(false);
    } else {
      await Application.setLaunchAtLogin(true);
      if (!DesktopServer.loginAgentCanRun() && await Application.launchAtLogin()) {
        await DesktopServer.setLoginAgent(false);
      }
    }
    return this.launchAtLogin();
  }

  restart(): Promise<boolean> {
    return this.local ? DesktopServer.restart() : Promise.resolve(false);
  }

  stopOnQuit(): void {
    if (this.local) DesktopServer.stopOnQuit();
  }

  managedOpenCodeCompatible(apiBaseUrl: string): Promise<boolean> {
    return this.local ? DesktopServer.managedOpencodeCompatible(apiBaseUrl) : Promise.resolve(false);
  }

  async takeNotificationClick(id: string) {
    const started = this.local ?? (await Promise.race([this.started, new Promise<null>((resolve) => setTimeout(() => resolve(null), 30_000))]))?.local;
    if (!started) return null;
    await started.catch(() => undefined);
    return clickSchema.parse(JSON.parse(await DesktopServer.takeNotificationClick(id)));
  }

  removeHelperNotifications(sessionId: string): void {
    if (this.local) DesktopServer.removeHelperNotifications(sessionId);
  }

  async updateIdle(): Promise<UpdateIdleState> {
    if (!this.local) return "unknown";
    return idleSchema.parse(await DesktopServer.updateIdle());
  }

  async pushFocus(): Promise<void> {
    if (!this.local) return;
    const focused = windows().some((window) => window.state()?.focused === true);
    await DesktopServer.setHostState(focused).catch(() => undefined);
  }

  private async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    for (;;) {
      const state = stateSchema.parse(JSON.parse(DesktopServer.state()));
      const notifications = notificationsSchema.parse(JSON.parse(DesktopServer.takeNotifications()));
      for (const payload of notifications) this.onNotification(payload);
      for (const { token, method } of requestsSchema.parse(JSON.parse(DesktopServer.takeRequests()))) {
        void this.onRequest(method).then(
          (value) => DesktopServer.answerRequest(token, true, JSON.stringify(value ?? null)),
          (error: Error) => DesktopServer.answerRequest(token, false, error.message),
        );
      }
      if (state.portChanged) {
        this.onPortChanged();
        return;
      }
      if (state.phase === "stopped") {
        this.watching = false;
        return;
      }
      await DesktopServer.nextChange(state.revision);
    }
  }
}
