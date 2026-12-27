import { appInfo, effect, untracked, wakeCount } from "nsh";
import { Menu, windows } from "nsh/desktop";
import type { WindowRef } from "nsh/desktop";
import { DesktopHosts, DesktopNative, DesktopOpenIn, DesktopSsh, ServerSwitch, SystemIdle } from "openchamber-native";
import { z } from "zod";
import type { WebAPIsOptions } from "@web/api";

import { openConfirmedAppLink } from "../host/open-app-link";
import { openUrl } from "../host/open-url";
import { browserCommands } from "./browser";
import { pickThemeFile, type PickedThemeFile } from "./theme-file";
import { saveFileDownload } from "./save-download";
import { relayTunnelBridge, tunnelCommands, type RelayMessage, type RelayTunnelEvent } from "./tunnels";
import { externalUrl } from "./external-url";
import { QUAKE_UNASSIGNED, quakeHeight } from "./hotkeys";
import { keepAwakeArgs } from "./keep-awake";
import { deepLinkHostForRuntimeKey } from "./links";
import { menuShortcutsSchema } from "./menu";
import { traySnapshotSchema } from "./tray";
import { windowRequest } from "./window-request";
import { notificationInputSchema } from "./notifications";
import type { DesktopEvent, DesktopPlatform, DesktopShell, DesktopValue } from "./shell";

export type DesktopArgs = { readonly [key: string]: DesktopValue | undefined };

export type DesktopBridge = {
  commands: ReadonlySet<string>;
  invoke(command: string, args?: DesktopArgs): Promise<DesktopValue>;
  listen(event: string, handler: (event: DesktopEvent) => void): Promise<() => void>;
  openDialog(options: DesktopArgs): Promise<DesktopValue>;
  openExternal(url: string): Promise<DesktopValue>;
  grantFileAccess(): Promise<null>;
  pathForFile(): string;
  clipboard?: {
    readSelection(): Promise<string>;
    writeSelection(text: string): Promise<boolean>;
  };
  pickThemeFile?(): Promise<PickedThemeFile | null>;
  saveFileDownload?: WebAPIsOptions["saveFileDownload"];
  relayDevTunnelListen?(handler: (event: RelayTunnelEvent) => void): void;
  relayDevTunnelPost?(connectionId: string, message: RelayMessage): void;
};

export type DesktopIdentity = {
  electron: { runtime: "electron"; arch: string; trayEnabled: boolean; nativeFrame: boolean; transparentWindow: boolean };
  platform: "darwin" | "win32" | "linux";
};

const ELECTRON_PLATFORM = { macos: "darwin", windows: "win32", linux: "linux" } as const satisfies Record<DesktopPlatform, DesktopIdentity["platform"]>;

export function desktopIdentity(shellPlatform: DesktopPlatform, trayEnabled: boolean): DesktopIdentity {
  return {
    electron: { runtime: "electron", arch: DesktopNative.arch(), trayEnabled, nativeFrame: true, transparentWindow: false },
    platform: ELECTRON_PLATFORM[shellPlatform],
  };
}

const text = z.string().trim().catch("");
const flag = z.boolean().catch(false);
const coordinate = z.coerce.number().refine(Number.isFinite).optional().catch(undefined);
const none = z.object({});

const dialogSchema = z.object({
  directory: flag,
  multiple: flag,
  returnGrant: flag,
  title: z.string().optional().catch(undefined),
  defaultPath: text,
  filters: z.array(z.object({
    name: z.string().trim().catch(""),
    extensions: z.array(z.string().trim().catch("")).catch([]),
  }).catch({ name: "", extensions: [] })).catch([]),
});

const jsonValue = z.json();
const argsSchema = z.record(z.string(), jsonValue);
const editorPlanSchema = z.union([
  z.object({ url: z.string().regex(/^(vscode|vscode-insiders|zed):\/\//) }),
  z.object({ opened: z.literal(false), reason: z.string(), settings: z.array(z.string()) }),
]);
const parseJson = (text: string): DesktopValue => jsonValue.parse(JSON.parse(text));
const headersArg = z.record(z.string(), z.string()).catch({});
const OWN_MENU_COMMANDS: ReadonlySet<string> = new Set(["desktop_set_close_tab_target", "desktop_set_menu_shortcuts"]);
const FAST_PROBE_MS = 2_000;
const RETRY_PROBE_MS = 10_000;

type Handler = (args: DesktopArgs) => DesktopValue | Promise<DesktopValue>;

function command<S extends z.ZodType>(schema: S, run: (args: z.infer<S>) => DesktopValue | Promise<DesktopValue>): Handler {
  return (args) => run(schema.parse(args));
}

const savedHostsSchema = z.object({ hosts: z.array(z.object({ id: z.string() })).catch([]) });
const isSavedHost = (id: string): boolean => id === "local"
  || (!DesktopHosts.remoteMachinesBlocked() && savedHostsSchema.parse(JSON.parse(DesktopHosts.get())).hosts.some((host) => host.id === id));

export function shellCommands(shell: DesktopShell, windowId: string): Map<string, Handler> {
  const launchAtLogin = !appInfo().development;
  const handlers = new Map<string, Handler>([
    ["desktop_focus_main_window", command(z.object({ sessionId: text, directory: text, mode: text, projectId: text }), (args) => {
      if (args.sessionId) return { focused: shell.focusMainWindow(windowId, "openchamber:open-session", { sessionId: args.sessionId, directory: args.directory }) };
      const draft = args.mode === "draft" ? "openchamber:open-draft-session" : null;
      return { focused: shell.focusMainWindow(windowId, draft, { directory: args.directory, projectId: args.projectId }) };
    })],
    ["desktop_set_window_runtime_key", command(z.object({ runtimeKey: text }), ({ runtimeKey }) => {
      shell.setRuntimeKey(windowId, runtimeKey);
      return null;
    })],
    ["desktop_set_menu_shortcuts", command(z.object({ shortcuts: menuShortcutsSchema }), ({ shortcuts }) => {
      shell.setMenuShortcuts(shortcuts);
      return null;
    })],
    ["desktop_set_locale", command(z.object({ locale: z.string().optional().catch(undefined) }), ({ locale }) => {
      if (locale !== undefined) shell.setMenuLocale(locale);
      return null;
    })],
    ["desktop_take_pending_host_actions", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingHostActions() : []))],
    ["desktop_take_pending_tracker_item", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingTrackerItem() : null))],
    ["desktop_take_pending_workflow_run", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingWorkflowRun() : null))],
    ["desktop_set_close_tab_target", command(z.object({ active: flag }), ({ active }) => {
      shell.setCloseTabTarget(windowId, active);
      return null;
    })],
    ["desktop_take_pending_session_links", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingSessionLinks() : []))],
    ["desktop_take_pending_extension_installs", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingInstalls("extensions") : []))],
    ["desktop_take_pending_theme_installs", command(none, () => (shell.isPrimary(windowId) ? shell.takePendingInstalls("themes") : []))],
    ["desktop_notify", command(notificationInputSchema, async (payload) => {
      await shell.notify(windowId, payload);
      return null;
    })],
    ["desktop_clear_session_notifications", command(z.object({ sessionId: text }), async ({ sessionId }) => {
      if (sessionId) await shell.clearSessionNotifications(sessionId);
      return null;
    })],
    ["desktop_tray_update", command(traySnapshotSchema.extend({ dockBadgeCount: z.number().refine(Number.isFinite).catch(0) }), async ({ dockBadgeCount, ...snapshot }) => {
      await shell.windowSummary(windowId, { snapshot, badge: Math.max(0, Math.floor(dockBadgeCount)) });
      return null;
    })],
    ["desktop_tray_actions_ready", command(none, () => {
      shell.uiListens(windowId);
      return null;
    })],
    ["desktop_set_tray_locale", command(z.object({ locale: z.string().catch("en") }), ({ locale }) => {
      shell.setTrayLocale(locale);
      return null;
    })],
    ["desktop_get_keep_awake", command(none, () => shell.keepAwake.status())],
    ["desktop_set_keep_awake", command(keepAwakeArgs, ({ mode }) => shell.keepAwake.set(mode))],
    ["desktop_get_system_idle_state", command(none, async () => {
      const state = await SystemIdle.state();
      return { state, active: state === "active" };
    })],
    ["desktop_get_minimize_to_tray", command(none, () => shell.minimizeToTrayStatus())],
    ["desktop_set_minimize_to_tray", command(z.object({ enabled: flag }), ({ enabled }) => shell.setMinimizeToTray(enabled))],
    ["desktop_ssh_connect", command(z.object({ id: text }), ({ id }) => {
      shell.quitSignal.throwIfAborted();
      DesktopSsh.connect(id);
      shell.nativeEvents.watchSsh(id);
      return null;
    })],
    ["desktop_ssh_disconnect", command(z.object({ id: text }), ({ id }) => {
      DesktopSsh.disconnect(id);
      shell.nativeEvents.watchSsh(id);
      return null;
    })],
    ["desktop_open_in_app_over_ssh", command(z.object({ projectPath: text, appId: text, runtimeKey: text }), async ({ projectPath, appId, runtimeKey }) => {
      const machine = deepLinkHostForRuntimeKey(runtimeKey);
      if (!machine || runtimeKey !== shell.windowRuntimeKey(windowId)) {
        return { opened: false, reason: "instance-changed", settings: [] };
      }
      const planned = editorPlanSchema.parse(JSON.parse(await DesktopSsh.editorLink(machine, appId, projectPath)));
      if (!("url" in planned)) return planned;
      if (shell.windowRuntimeKey(windowId) !== runtimeKey) return { opened: false, reason: "instance-changed", settings: [] };
      try {
        if (!(await openConfirmedAppLink(planned.url)).opened) return { opened: false, reason: "launch-failed", settings: [] };
      } catch {
        return { opened: false, reason: "launch-failed", settings: [] };
      }
      return { opened: true };
    })],
    ["desktop_get_mini_chat_global_shortcut", command(none, () => shell.hotkeys.miniChatStatus())],
    ["desktop_set_mini_chat_global_shortcut", command(z.object({ combo: z.string().nullable().catch(null) }), ({ combo }) => shell.hotkeys.setMiniChat(combo))],
    ["desktop_get_quake_mode", command(none, () => shell.hotkeys.quakeStatus())],
    ["desktop_set_quake_mode_enabled", command(z.object({ enabled: flag }), ({ enabled }) => shell.hotkeys.setQuakeEnabled(enabled))],
    ["desktop_set_quake_mode_shortcut", command(z.object({ combo: z.string().nullable().catch(null) }), ({ combo }) => shell.hotkeys.setQuakeShortcut(combo === QUAKE_UNASSIGNED ? QUAKE_UNASSIGNED : combo))],
    ["desktop_set_quake_mode_height", command(z.object({ heightFraction: z.union([z.number(), z.string()]).catch(1) }), ({ heightFraction }) => shell.hotkeys.setQuakeHeight(quakeHeight(heightFraction)))],
    ["desktop_server_service_status", command(none, () => shell.server.status())],
    ["desktop_server_set_keep_running", command(z.object({ enabled: flag }), ({ enabled }) => shell.server.setKeepRunning(enabled))],
    ["desktop_server_restart", command(none, () => shell.server.restart())],
    ["desktop_server_quit_and_stop", command(none, () => shell.requestQuit(true))],
    ["desktop_managed_opencode_compatible", command(z.object({ apiBaseUrl: text }), ({ apiBaseUrl }) => shell.server.managedOpenCodeCompatible(apiBaseUrl))],
    ["desktop_restart", command(none, async () => {
      await shell.restart();
      return null;
    })],
    ["desktop_check_for_updates", command(none, () => shell.updater.check(null))],
    ["desktop_download_and_install_update", command(none, async () => {
      await shell.updater.download();
      return null;
    })],
    ["desktop_get_idle_update", command(none, () => shell.idleUpdate.snapshot())],
    ["desktop_queue_idle_update", command(none, async () => {
      const version = shell.updater.downloadedRelease();
      if (!version) throw new Error("No downloaded update");
      return shell.idleUpdate.queue({ version, channel: await shell.updater.channel() });
    })],
    ["desktop_cancel_idle_update", command(none, () => shell.idleUpdate.cancel())],
    ["desktop_get_update_channel", command(none, async () => ({ channel: await shell.updater.channel() }))],
    ["desktop_set_update_channel", command(z.object({ channel: z.enum(["stable", "canary"]) }), async ({ channel }) => ({ channel: await shell.updater.setChannel(channel) }))],
    ["desktop_get_auto_update", command(none, async () => ({ supported: shell.updater.supported(), enabled: await shell.updater.autoUpdate() }))],
    ["desktop_set_auto_update", command(z.object({ enabled: flag }), async ({ enabled }) => ({ supported: shell.updater.supported(), enabled: await shell.updater.setAutoUpdate(enabled) }))],
    ["desktop_get_launch_at_login", command(none, async () => (
      launchAtLogin ? { supported: true, enabled: await shell.server.launchAtLogin() } : { supported: false, enabled: false }
    ))],
    ["desktop_set_launch_at_login", command(z.object({ enabled: flag }), async ({ enabled }) => {
      if (!launchAtLogin) return { supported: false, enabled: false };
      return { supported: true, enabled: await shell.server.setLaunchAtLogin(enabled) };
    })],
  ]);
  for (const [name, run] of tunnelCommands(windowId)) handlers.set(name, run);
  const openMiniChat = shell.openMiniChat;
  if (openMiniChat) {
    handlers.set("desktop_open_session_mini_chat_window", command(z.object({ sessionId: text, directory: text }), ({ sessionId, directory }) => {
      if (!sessionId) throw new Error("sessionId is required");
      openMiniChat({ sessionId, directory, opener: windowId });
      return null;
    }));
    handlers.set("desktop_open_draft_mini_chat_window", command(z.object({ directory: text, projectId: text }), ({ directory, projectId }) => {
      openMiniChat({ directory, projectId, opener: windowId });
      return null;
    }));
  }
  if (shell.canOpenAppWindow()) {
    handlers.set("desktop_new_window", command(none, () => {
      shell.openAppWindow();
      return null;
    }));
  }
  const openHostWindow = shell.openHostWindow;
  if (openHostWindow) {
    handlers.set("desktop_new_window_for_host", command(z.object({ hostId: text }), ({ hostId }) => {
      if (DesktopHosts.remoteMachinesBlocked() && hostId !== "local") throw new Error("Your organization's policy turns off other machines on this computer.");
      openHostWindow({ hostId });
      return null;
    }));
    const open = (runtimeKey: string, event: string, detail: { [key: string]: DesktopValue | undefined }) => {
      const hostId = deepLinkHostForRuntimeKey(runtimeKey);
      if (!hostId || !isSavedHost(hostId)) return { opened: false };
      shell.openOnHost({ hostId, route: { event, detail } });
      return { opened: true };
    };
    handlers.set("desktop_open_host_session", command(z.object({ runtimeKey: text, sessionId: text, messageId: text }), ({ runtimeKey, sessionId, messageId }) => {
      if (!runtimeKey || !sessionId) throw new Error("runtimeKey and sessionId are required");
      return open(runtimeKey, "openchamber:open-session", { sessionId, messageId: messageId || undefined, runtimeKey, routed: true });
    }));
    handlers.set("desktop_open_host_workflow_run", command(z.object({ runtimeKey: text, runId: text, directory: text }), ({ runtimeKey, runId, directory }) => (
      runId && directory ? open(runtimeKey, "openchamber:open-workflow-run", { runId, directory }) : { opened: false }
    )));
    handlers.set("desktop_open_host_tracker_item", command(z.object({ runtimeKey: text, itemUrl: text, directory: text }), ({ runtimeKey, itemUrl, directory }) => {
      const url = z.url({ protocol: /^https?$/ }).safeParse(itemUrl);
      if (!url.success || new URL(url.data).username || new URL(url.data).password) return { opened: false };
      return open(runtimeKey, "openchamber:open-tracker-item", { url: url.data, directory: directory || undefined });
    }));
  }
  return handlers;
}

export function createDesktopBridge(shell: DesktopShell, window: WindowRef): DesktopBridge {
  const windowState = () => window.state();
  const native = DesktopNative.capabilities();
  const windowLifetime = new AbortController();
  let pinned = windowRequest?.kind === "mini-chat";
  let lastMode = windowState()?.mode ?? "normal";

  if (shell.link) shell.focusChanged(window.id, windowState()?.focused === true);
  window.on("focusChange", ({ focused }) => shell.focusChanged(window.id, focused));

  window.on("modeChange", ({ mode, minimized }) => {
    if ((mode === "maximized") !== (lastMode === "maximized")) {
      shell.emit(window.id, "openchamber:window-maximized-changed", { maximized: mode === "maximized" });
    }
    if (shell.platform === "macos" && (mode === "fullScreen") !== (lastMode === "fullScreen")) shell.emit(window.id, "openchamber:window-resized");
    lastMode = mode;
    shell.emit(window.id, "openchamber:window-visibility", !minimized && (windowState()?.visible ?? true));
  });
  if (shell.platform === "macos") window.on("boundsChange", () => shell.emit(window.id, "openchamber:window-resized"));
  window.on("close", () => {
    windowLifetime.abort();
    shell.windowClosed(window.id);
  });
  if (window.main && shell.platform !== "macos") {
    window.set({ closeOnPress: false });
    window.on("closePress", () => {
      void shell.closeWindow(window);
    });
  }
  const wakesAtStart = untracked(wakeCount);
  effect(() => {
    if (wakeCount() > wakesAtStart) shell.emit(window.id, "openchamber:system-resume", { timestamp: Date.now() });
  });

  const handlers = new Map<string, Handler>([
    ["desktop_close_current_window", command(none, async () => {
      await shell.closeWindow(window);
      return null;
    })],
    ["desktop_minimize_current_window", command(none, () => {
      window.minimize();
      return null;
    })],
    ["desktop_toggle_current_window_maximized", command(none, () => {
      const maximized = windowState()?.mode === "maximized";
      window.setMode(maximized ? "normal" : "maximized");
      return { maximized: !maximized };
    })],
    ["desktop_get_current_window_state", command(none, () => {
      const state = windowState();
      return { maximized: state?.mode === "maximized", visible: Boolean(state?.visible) };
    })],
    ["desktop_is_window_fullscreen", command(none, () => windowState()?.mode === "fullScreen")],
    ["desktop_focus_window", command(none, () => {
      window.focus();
      return true;
    })],
    ["desktop_set_window_title", command(z.object({ title: z.string().optional().catch(undefined) }), ({ title }) => {
      if (title !== undefined) window.set({ title });
      return null;
    })],
    ["desktop_start_window_drag", command(none, () => null)],
    ["desktop_set_window_pinned", command(z.object({ pinned: flag }), (args) => {
      pinned = args.pinned;
      window.set({ level: pinned ? "floating" : "normal" });
      return { pinned };
    })],
    ["desktop_get_window_pinned", command(none, () => ({ pinned }))],
    ["desktop_show_app_menu", command(z.object({ x: coordinate, y: coordinate, locale: z.string().catch("en") }), ({ x, y, locale }) => {
      const at = x !== undefined && y !== undefined ? { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) } : undefined;
      void Menu.popup(shell.menu(locale), at);
      return null;
    })],
    ["desktop_set_window_theme", command(none, () => null)],
    ["desktop_collect_local_diagnostics", command(none, () => ({ events: [], coverage: [{ source: "desktop shell", status: "unavailable" }] }))],
    ["desktop_get_lan_address", command(none, () => DesktopNative.lanAddress())],
    ["desktop_hosts_get", command(none, () => parseJson(DesktopHosts.get()))],
    ["desktop_host_save", command(z.object({ host: jsonValue }), ({ host }) => {
      DesktopHosts.saveHost(JSON.stringify(host));
      return null;
    })],
    ["desktop_host_remove", command(z.object({ id: z.string().min(1) }), ({ id }) => {
      DesktopHosts.removeHost(id);
      return null;
    })],
    ["desktop_host_default_set", command(z.object({ id: z.string().min(1) }), ({ id }) => {
      DesktopHosts.setDefault(id);
      return null;
    })],
    ["desktop_local_client_token_get", command(none, () => DesktopHosts.localClientToken())],
    ["desktop_install_id_get", command(none, () => DesktopHosts.installId(crypto.randomUUID()))],
    ["desktop_host_probe", command(z.object({ url: text, clientToken: text, requestHeaders: headersArg, expectedServerId: text }), async (args) => {
      const probe = (timeout: number) => DesktopHosts.probe(args.url, args.clientToken, JSON.stringify(args.requestHeaders), args.expectedServerId, timeout).then(parseJson);
      const fast = await probe(FAST_PROBE_MS);
      return z.object({ status: z.string() }).safeParse(fast).data?.status === "unreachable" ? probe(RETRY_PROBE_MS) : fast;
    })],
    ["desktop_remote_password_login", command(z.object({ url: text, password: z.string().catch(""), trustDevice: flag, requestHeaders: headersArg }), async (args) => (
      parseJson(await DesktopHosts.passwordLogin(args.url, args.password, args.trustDevice, JSON.stringify(args.requestHeaders), DesktopHosts.installId(crypto.randomUUID())))
    ))],
    ["desktop_host_update_server", command(z.object({ hostId: text }), async ({ hostId }) => parseJson(await DesktopHosts.updateServer(hostId)))],
    ["desktop_switch_to_local", command(none, async () => ["switched", "superseded"].includes((await ServerSwitch.switchTo("local")).status))],
    ["desktop_ssh_instances_get", command(none, () => parseJson(DesktopSsh.instances()))],
    ["desktop_ssh_instances_set", command(z.object({ config: jsonValue.optional(), input: jsonValue.optional() }), ({ config, input }) => {
      DesktopSsh.setInstances(JSON.stringify(config ?? input ?? { instances: [] }));
      return null;
    })],
    ["desktop_ssh_import_hosts", command(none, () => parseJson(DesktopSsh.importHosts()))],
    ["desktop_ssh_status", command(z.object({ id: text }), ({ id }) => parseJson(DesktopSsh.status(id || null)))],
    ["desktop_ssh_logs", command(z.object({ id: text, limit: z.number().int().positive().catch(200) }), ({ id, limit }) => DesktopSsh.logs(id, limit))],
    ["desktop_ssh_logs_clear", command(z.object({ id: text }), ({ id }) => {
      DesktopSsh.clearLogs(id);
      return null;
    })],
    ["desktop_get_app_version", command(none, () => appInfo().version ?? "")],
    ["desktop_open_external_url", command(z.object({ url: text }), async ({ url }) => {
      if (!url) throw new Error("URL is required");
      await openUrl(externalUrl(url));
      return null;
    })],
  ]);

  if (native.openPaths) {
    handlers.set("desktop_open_path", command(z.object({ path: text, app: text }), async ({ path, app }) => {
      await DesktopNative.open(path, app || null);
      return null;
    }));
    handlers.set("desktop_reveal_path", command(z.object({ path: text }), async ({ path }) => {
      await DesktopNative.reveal(path);
      return null;
    }));
  }
  if (native.pickPaths) {
    handlers.set("desktop_save_markdown_file", command(z.object({ defaultFileName: text, content: z.string().catch("") }), ({ defaultFileName, content }) => {
      if (!defaultFileName) throw new Error("Default file name is required");
      return DesktopNative.save(defaultFileName, "md", content);
    }));
  }
  handlers.set("desktop_pick_theme_file", command(none, () => pickThemeFile()));
  if (shell.platform === "linux") {
    handlers.set("desktop_clipboard_read_selection", command(none, () => DesktopNative.readSelection()));
    handlers.set("desktop_clipboard_write_selection", command(z.object({ text: z.string().optional().catch(undefined) }), ({ text }) => (
      text === undefined ? false : DesktopNative.writeSelection(text)
    )));
  }
  for (const [name, run] of browserCommands()) handlers.set(name, run);
  if (!DesktopNative.unproven()) handlers.delete("desktop_browser_fetch_favicon");
  const link = shell.link;
  for (const [name, run] of shellCommands(shell, window.id)) {
    handlers.set(name, link ? (args) => {
      if (OWN_MENU_COMMANDS.has(name)) void run(args);
      return link.call(name, args);
    } : run);
  }
  const openContextWindow = shell.openContextWindow;
  if (openContextWindow) {
    const ownerId = z.object({ ownerId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) });
    handlers.set("desktop_open_context_window", command(ownerId, ({ ownerId: owner }) => {
      openContextWindow(owner);
      return null;
    }));
    handlers.set("desktop_reveal_context_window", command(ownerId, ({ ownerId: owner }) => {
      windows().find((entry) => entry.id === `context-${owner}`)?.show();
      return null;
    }));
    handlers.set("desktop_take_context_window_restore", command(none, () => []));
  }
  if (DesktopOpenIn.supported()) {
    const target = z.object({ appId: text, appName: text });
    handlers.set("desktop_open_in_app", command(target.extend({ projectPath: text }), ({ projectPath, appId, appName }) => {
      DesktopOpenIn.openProject(projectPath, appId, appName);
      return null;
    }));
    handlers.set("desktop_open_file_in_app", command(target.extend({ filePath: text }), ({ filePath, appId, appName }) => {
      DesktopOpenIn.openFile(filePath, appId, appName);
      return null;
    }));
    handlers.set("desktop_get_installed_apps", command(z.object({ apps: z.array(z.string()).catch([]), force: flag }), ({ apps, force }) => {
      const cached = z.looseObject({ isCacheStale: z.boolean() }).parse(JSON.parse(DesktopOpenIn.cachedApps()));
      if (cached.isCacheStale || force) shell.nativeEvents.refreshInstalledApps(apps);
      return parseJson(DesktopOpenIn.cachedApps());
    }));
  }
  if (window.main) shell.mainWindowLoaded();

  const invoke = async (name: string, args: DesktopArgs = {}): Promise<DesktopValue> => {
    const handler = handlers.get(name);
    if (!handler) throw new Error(`Unknown desktop command: ${name}`);
    return await handler(argsSchema.parse(JSON.parse(JSON.stringify(args))));
  };

  const bridge: DesktopBridge = {
    commands: new Set(handlers.keys()),
    invoke,
    async listen(event, handler) {
      return shell.listen(window.id, event, handler);
    },
    async openDialog(options) {
      if (!native.pickPaths) throw new Error("Native file dialogs are not available on this platform yet");
      const request = dialogSchema.parse(options);
      const picked = await DesktopNative.pick({
        directory: request.directory,
        multiple: request.multiple,
        title: request.title ?? null,
        defaultPath: request.defaultPath || null,
        filters: request.filters.map((filter) => ({ name: filter.name || "Files", extensions: filter.extensions.filter(Boolean) })),
      });
      if (picked === null) return null;
      const entries: DesktopValue[] = request.returnGrant && !request.directory ? picked.map((path) => ({ path })) : picked;
      return request.multiple ? entries : entries[0] ?? null;
    },
    openExternal: (url) => invoke("desktop_open_external_url", { url }),
    async grantFileAccess() {
      return null;
    },
    pathForFile() {
      return "";
    },
    pickThemeFile: () => pickThemeFile(),
    ...(shell.platform === "linux" ? {
      clipboard: {
        readSelection: async () => {
          const selection = await invoke("desktop_clipboard_read_selection");
          return typeof selection === "string" ? selection : "";
        },
        writeSelection: async (selection: string) => (await invoke("desktop_clipboard_write_selection", { text: selection })) === true,
      },
    } : {}),
    ...relayTunnelBridge(window.id),
  };
  if (native.pickPaths) {
    bridge.saveFileDownload = (filename, read, transfer) => shell.trackDownload(
      saveFileDownload(filename, read, AbortSignal.any([windowLifetime.signal, shell.quitSignal]), transfer),
    );
  }
  return bridge;
}
