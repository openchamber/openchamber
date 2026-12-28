import { colorScheme, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import { useContext } from "react";
import { z } from "zod";

import type { ProjectActionRun, ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs, TerminalAPI } from "@/lib/api/types";
import { setAnnouncedDevServers } from "@/lib/browser/announcedServers";
import { reachesDevServersThroughTunnel } from "@/lib/browser/devTunnel";
import { createDesktopSshInstance } from "@/lib/desktopSsh";
import { fetchProjectSetup } from "@/lib/openchamberConfig";
import type { OpenChamberProjectAction, ProjectRef } from "@/lib/openchamberConfig";
import { normalizeTerminalDirectory } from "@/lib/pathNormalization";
import { hasOpenUrlTemplate, normalizeManualOpenUrl, resolveOpenUrl } from "@/lib/projectActionOpenUrl";
import { AUTO_DISCOVER_ACTION_ID, isProjectActionForPlatform, PROJECT_ACTIONS_UPDATED_EVENT, resolveProjectActionDesktopForwardUrl, toProjectActionRunKey } from "@/lib/projectActions";
import { ensureSharedSetupTrusted, getSharedTrustConfirmationSnapshot, settleSharedTrustConfirmation, subscribeSharedTrustConfirmation } from "@/lib/sharedTrustConfirmation";
import { extractAnnouncedUrls, extractProjectActionUrl, extractProxiedPorts } from "@/lib/terminalPreview";
import { getDefaultTheme } from "@/lib/theme/themes";
import { ACTIVE_PROJECT_ACTION_LIFECYCLES, useTerminalStore } from "@/stores/useTerminalStore";
import { useUIStore } from "@/stores/useUIStore";

import { desktopBridge } from "../../desktop";
import type { DesktopBridge } from "../../desktop";
import { openExternal } from "../../host/open";
import { browserPreviewAvailable } from "../../lib/browser/preview-availability";
import { t } from "../../lib/i18n";
import { terminalRevision } from "../../sources/native-signals";
import { memo, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from "../../state/runtime-switch";
import { getSafeStorage } from "../../state/safe-storage";
import { toast } from "../../ui/toast";
import { discoverProjectAction } from "./project-action-discovery";

export type ProjectActionScope = {
  project: ProjectRef;
  directory: string;
  projectDirectory: string;
  runtime: string;
};

type RunWatch = {
  action: OpenChamberProjectAction;
  waiting: boolean;
  opened: boolean;
  offering: boolean;
  announced: string[];
  proxiedPorts: number[];
  tail: string;
  timeout?: ReturnType<typeof setTimeout>;
  settle?: ReturnType<typeof setTimeout>;
};

const selectionsKey = "oc.projectActions.selectedAction.v1";
const selectionsSchema = z.record(z.string(), z.record(z.string(), z.string()));
const store = () => snapshot(useTerminalStore);
const ui = () => snapshot(useUIStore);

const sshForward = z.object({
  id: z.string().min(1),
  enabled: z.boolean().catch(true),
  type: z.enum(["local", "remote", "dynamic"]).catch("local"),
  localHost: z.string().optional(),
  localPort: z.number().optional(),
  remoteHost: z.string().optional(),
  remotePort: z.number().optional(),
});
const sshInstance = z.object({
  id: z.string().min(1),
  localForward: z.object({ bindHost: z.enum(["127.0.0.1", "localhost", "0.0.0.0"]).catch("127.0.0.1") }).optional(),
  portForwards: z.array(z.unknown()).catch([]),
});
const sshConfig = z.object({ instances: z.array(z.unknown()) });

async function desktopForwardUrl(bridge: DesktopBridge, selection: string | undefined): Promise<string | null> {
  const { instances } = sshConfig.parse(await bridge.invoke("desktop_ssh_instances_get"));
  return resolveProjectActionDesktopForwardUrl(selection, instances.flatMap((value) => {
    const instance = sshInstance.safeParse(value).data;
    if (!instance) return [];
    const defaults = createDesktopSshInstance(instance.id, "");
    return [{
      ...defaults,
      localForward: instance.localForward ?? defaults.localForward,
      portForwards: instance.portForwards.flatMap((forward) => sshForward.safeParse(forward).data ?? []),
    }];
  }));
}

function readSelections(): Record<string, Record<string, string>> {
  try {
    const parsed = selectionsSchema.safeParse(JSON.parse(getSafeStorage().getItem(selectionsKey) ?? "{}"));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function watchExit(terminal: TerminalAPI, run: ProjectActionRun): Promise<boolean> {
  return new Promise((resolve) => {
    let subscription: ReturnType<TerminalAPI["connect"]> | undefined;
    let done = false;
    const finish = (exited: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      subscription?.close();
      resolve(exited);
    };
    const timeout = setTimeout(() => finish(false), 1000);
    subscription = terminal.connect(run.sessionId, {
      onEvent: (event) => {
        if (event.type === "exit" || (event.type === "snapshot" && event.status === "exited")) finish(true);
      },
      onError: (error, fatal) => {
        if (fatal && (error.code === "SESSION_NOT_FOUND" || error.code === "KILLED")) finish(true);
      },
    }, run.directory);
    if (done) subscription.close();
  });
}

export function useProjectActionsRunner(
  scope: Accessor<ProjectActionScope | null>,
  hostDirectory: Accessor<string | null | undefined>,
): Accessor<ProjectActionsRunner | null> {
  const themeContext = useHook(() => useContext(ThemeSystemContext));
  const theme = () => themeContext()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark");
  const controller = signal<ReturnType<typeof mountRunner> | null>(null);

  effect(() => {
    const target = scope();
    const apis = getRegisteredRuntimeAPIs();
    if (!target || !apis) {
      controller.set(null);
      return;
    }
    const runtimeCurrent = captureRuntimeInstance();
    const current = () => runtimeCurrent() && untracked(scope) === target;
    const mounted = untracked(() => mountRunner(target, apis, hostDirectory, theme, current, runtimeCurrent));
    controller.set(mounted);
    return mounted.dispose;
  });

  effect(() => {
    const mounted = controller();
    if (!mounted?.observed()) return;
    terminalRevision();
    untracked(() => mounted.refresh());
  });

  return memo(() => controller()?.runner() ?? null);
}

function mountRunner(
  scope: ProjectActionScope,
  apis: RuntimeAPIs,
  hostDirectory: Accessor<string | null | undefined>,
  theme: Accessor<ReturnType<typeof getDefaultTheme>>,
  isCurrent: () => boolean,
  runtimeCurrent: () => boolean,
) {
  const { terminal, git } = apis;
  const { directory, projectDirectory, project, runtime } = scope;
  const directories = projectDirectory && directory !== projectDirectory ? [directory, projectDirectory] : [directory];
  const directoryKeys = directories.map(normalizeTerminalDirectory);
  const actions = signal<OpenChamberProjectAction[]>([]);
  const selected = signal(readSelections()[runtime]?.[project.id] ?? null);
  const loading = signal(true);
  const observerCount = signal(0);
  const version = signal(0);
  const watches = new Map<string, RunWatch>();
  const streams = new Map<string, () => void>();
  const starting = new Set<string>();
  const listings = new Map<string, Promise<boolean>>();
  const refreshQueued = new Set<string>();
  let loadedRequest = 0;
  let disposed = false;
  const active = () => !disposed && isCurrent();
  const dismissTrust = () => {
    if (getSharedTrustConfirmationSnapshot()?.project === project) settleSharedTrustConfirmation("skip");
  };
  const stopRuntimeListener = subscribeRuntimeEndpointWillChange(dismissTrust);
  const trust = async (setup: Awaited<ReturnType<typeof fetchProjectSetup>>) => {
    const unsubscribe = subscribeSharedTrustConfirmation(() => { if (!active()) dismissTrust(); });
    try {
      return active() && await ensureSharedSetupTrusted(project, setup) && active();
    } finally {
      unsubscribe();
    }
  };
  const executionDirectory = (action: OpenChamberProjectAction) =>
    action.id !== AUTO_DISCOVER_ACTION_ID && action.runIn === "parent" ? projectDirectory || directory : directory;
  const autoAction = (): OpenChamberProjectAction => ({
    id: AUTO_DISCOVER_ACTION_ID,
    name: t("projectActions.actions.autoDiscover"),
    command: "",
    icon: "scan-2",
    autoOpenUrl: true,
  });
  const displayActions = () => [...actions(), autoAction()];
  const bump = () => version.update((value) => value + 1);

  const load = async () => {
    const request = ++loadedRequest;
    loading.set(true);
    try {
      const setup = await fetchProjectSetup(project);
      if (active() && request === loadedRequest) {
        actions.set(setup.projectActions.filter((action) => isProjectActionForPlatform(action, setup.platform)));
      }
    } catch {} finally {
      if (active() && request === loadedRequest) loading.set(false);
    }
  };

  const list = (cwd: string) => {
    const existing = listings.get(cwd);
    if (existing) return existing;
    if (!terminal.listSessions) return Promise.resolve(false);
    const startedActionMutationRevisions = store().captureStartedActionMutationRevisions(cwd);
    const pending = terminal.listSessions(cwd).then((sessions) => {
      if (!active()) return false;
      store().reconcileServerSessions(cwd, sessions, { startedActionMutationRevisions });
      return true;
    }).catch(() => false).finally(() => listings.delete(cwd));
    listings.set(cwd, pending);
    return pending;
  };

  const actionTab = (cwd: string, actionId: string) => store().getDirectoryState(cwd)?.tabs.find((tab) =>
    tab.purpose.type === "project-action" && tab.purpose.actionId === actionId);

  const liveRun = (action: OpenChamberProjectAction): ProjectActionRun | null => {
    const cwd = executionDirectory(action);
    const tab = actionTab(cwd, action.id);
    if (!tab || tab.purpose.type !== "project-action" || !tab.purpose.executionId || !tab.terminalSessionId
      || !ACTIVE_PROJECT_ACTION_LIFECYCLES.has(tab.lifecycle)) return null;
    return {
      directory: cwd, actionId: action.id, tabId: tab.id, sessionId: tab.terminalSessionId, executionId: tab.purpose.executionId,
      status: tab.lifecycle === "stopping" ? "stopping" : watches.get(tab.purpose.executionId)?.waiting ? "waiting-for-preview" : "running",
    };
  };

  const ownsExecution = (run: ProjectActionRun) =>
    runtimeCurrent() && store().matchesActionExecution(run.directory, run.tabId, run.executionId);
  const dropWatch = (id: string) => {
    const watch = watches.get(id);
    if (!watch) return;
    clearTimeout(watch.timeout);
    clearTimeout(watch.settle);
    watches.delete(id);
    if (watch.offering) setAnnouncedDevServers(executionDirectory(watch.action), []);
    bump();
  };
  const finishRun = (run: ProjectActionRun, dropSession = false) => {
    if (!ownsExecution(run)) return;
    const { directory: cwd, tabId, actionId, executionId } = run;
    const guard = { expectedExecutionId: executionId };
    if (dropSession) store().setTabSessionId(cwd, tabId, null, guard);
    store().setConnecting(cwd, tabId, false, guard);
    store().setTabLifecycle(cwd, tabId, "exited", guard);
    store().setTabPurpose(cwd, tabId, { type: "project-action", actionId, executionId: null });
    dropWatch(executionId);
  };

  const revealTerminal = (host: string, cwd: string) => {
    ui().openContextPanelTab(host, { mode: "terminal", targetDirectory: cwd === host ? null : cwd });
  };
  const updatePreview = (run: ProjectActionRun, url: string | null, locked: boolean, autoOpened = false) => {
    store().setTabPreviewUrl(run.directory, run.tabId, url, { locked, autoOpened, expectedExecutionId: run.executionId });
  };

  const scan = (run: ProjectActionRun, output: string) => {
    const watch = watches.get(run.executionId);
    if (!watch || !output || (watch.opened && !watch.offering)) return;
    const text = watch.tail + output;
    watch.tail = text.slice(-512);
    for (const port of extractProxiedPorts(text)) {
      if (!watch.proxiedPorts.includes(port)) watch.proxiedPorts.push(port);
    }
    const options = { proxiedPorts: watch.proxiedPorts, namedAddressesReachable: !reachesDevServersThroughTunnel() };
    if (watch.action.id !== AUTO_DISCOVER_ACTION_ID) {
      const url = extractProjectActionUrl(text, options);
      if (url) {
        watch.opened = true;
        openExternal(url);
        toast.success(t("projectActions.toast.openedUrlFromOutput"));
      }
      return;
    }
    const before = watch.announced.length;
    for (const url of extractAnnouncedUrls(text, options)) {
      if (!watch.announced.includes(url)) watch.announced.push(url);
    }
    if (before === watch.announced.length) return;
    if (watch.offering) {
      setAnnouncedDevServers(run.directory, watch.announced);
      return;
    }
    if (before > 0) return;
    watch.settle = setTimeout(() => {
      if (!active() || !ownsExecution(run)) return;
      clearTimeout(watch.timeout);
      watch.waiting = false;
      watch.opened = true;
      bump();
      if (watch.announced.length === 1) {
        setAnnouncedDevServers(run.directory, []);
        updatePreview(run, watch.announced[0], false, true);
        ui().openContextPreview(run.directory, watch.announced[0]);
      } else if (!browserPreviewAvailable) {
        store().setActiveTab(run.directory, run.tabId);
        revealTerminal(untracked(hostDirectory) || directory, run.directory);
      } else {
        watch.offering = true;
        setAnnouncedDevServers(run.directory, watch.announced);
        ui().openContextSurface(run.directory, "browser");
        toast.info(t("projectActions.toast.multipleServers"));
      }
    }, 3000);
  };

  const followRun = (run: ProjectActionRun) => {
    const { directory: cwd, tabId, executionId } = run;
    const guard = { expectedExecutionId: executionId };
    let closed = false;
    let subscription: ReturnType<TerminalAPI["connect"]> | undefined;
    streams.set(executionId, () => { closed = true; subscription?.close(); });
    subscription = terminal.connect(run.sessionId, {
      onEvent: (event) => {
        if (closed || !active() || !ownsExecution(run)) return;
        if (event.purpose?.type === "project-action" && event.purpose.executionId !== executionId) return;
        if (event.type === "snapshot") {
          if (event.purpose?.type === "project-action") store().setTabPurpose(cwd, tabId, event.purpose);
          const size = event.cols !== undefined && event.rows !== undefined ? { cols: event.cols, rows: event.rows } : undefined;
          store().replaceBuffer(cwd, tabId, event.data ?? "", event.sequence ?? 0, size);
          store().setConnecting(cwd, tabId, false, guard);
          scan(run, event.data ?? "");
          if (event.status === "exited") finishRun(run);
        } else if (event.type === "data" && event.data) {
          store().appendToBuffer(cwd, tabId, event.data, event.sequence, event.replayData);
          scan(run, event.data);
        } else if (event.type === "exit") {
          finishRun(run);
        }
      },
      onError: (_error, fatal) => {
        if (closed || !active() || !ownsExecution(run)) return;
        store().setConnecting(cwd, tabId, false, guard);
        if (fatal) finishRun(run, true);
      },
    }, cwd);
    if (closed) subscription.close();
  };

  const followTabs = () => {
    const alive = new Set<string>();
    for (const cwd of directories) {
      for (const tab of store().getDirectoryState(cwd)?.tabs ?? []) {
        if (tab.purpose.type !== "project-action" || !tab.purpose.executionId || !tab.terminalSessionId
          || !ACTIVE_PROJECT_ACTION_LIFECYCLES.has(tab.lifecycle)) continue;
        const { actionId, executionId } = tab.purpose;
        alive.add(executionId);
        if (!streams.has(executionId)) followRun({
          directory: cwd, actionId, executionId, sessionId: tab.terminalSessionId, tabId: tab.id, status: "running",
        });
      }
    }
    for (const [id, close] of streams) {
      if (alive.has(id)) continue;
      streams.delete(id);
      close();
      dropWatch(id);
    }
  };

  const runAction = async (entry: OpenChamberProjectAction) => {
    const cwd = executionDirectory(entry);
    const key = toProjectActionRunKey(cwd, entry.id);
    if (!active() || starting.has(key) || liveRun(entry)) return;
    starting.add(key);
    let createdRun: ProjectActionRun | null = null;
    try {
      let action = entry;
      if (entry.id === AUTO_DISCOVER_ACTION_ID || entry.source === "shared") {
        const setup = await fetchProjectSetup(project).catch((error: unknown) => {
          if (entry.source === "shared") throw error;
          return null;
        });
        if (!active()) return;
        const applicable = setup?.projectActions.filter((item) => isProjectActionForPlatform(item, setup.platform)) ?? [];
        if (entry.id === AUTO_DISCOVER_ACTION_ID) {
          const discovered = await discoverProjectAction(cwd, applicable);
          if (!active()) return;
          if (!discovered) throw new Error(t("contextPanel.preview.noDevServer"));
          if (discovered.shared && (!setup || !(await trust(setup)))) return;
          action = { ...autoAction(), command: discovered.command, openUrl: discovered.openUrl };
        } else {
          const latest = applicable.find((item) => item.id === entry.id && item.source === "shared");
          if (!setup || !latest || executionDirectory(latest) !== cwd || !(await trust(setup))) return;
          action = latest;
        }
      }
      if (!active()) return;
      const command = action.command.trim().replace(/\r\n|\r/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
      if (!command) throw new Error(t("projectActions.error.failedToRunAction"));

      const template = action.autoOpenUrl ? action.openUrl?.trim() ?? "" : "";
      let failedTemplate = false;
      const resolved = hasOpenUrlTemplate(template) ? await resolveOpenUrl(git, template, cwd).catch(() => {
        failedTemplate = true;
        return "";
      }) : template;
      const manual = normalizeManualOpenUrl(resolved);
      const desktop = desktopBridge();
      const forwardSelected = desktop && action.autoOpenUrl && Boolean(action.desktopOpenSshForward?.trim());
      const forward = desktop && forwardSelected
        ? await desktopForwardUrl(desktop, action.desktopOpenSshForward).catch(() => null)
        : null;
      if (!active()) return;

      const initial = actionTab(cwd, action.id);
      if (!initial?.terminalSessionId) await list(cwd);
      if (!active() || liveRun(action)) return;
      store().ensureDirectory(cwd);
      const tabId = actionTab(cwd, action.id)?.id ?? store().createTab(cwd);
      store().setTabLabel(cwd, tabId, action.name);
      store().setTabIconKey(cwd, tabId, action.icon || "play");
      store().setActiveTab(cwd, tabId);
      const id = store().allocateActionExecution(cwd, tabId, action.id);
      if (!id) throw new Error(t("projectActions.error.failedToCreateTerminalSession"));
      createdRun = { directory: cwd, actionId: action.id, tabId, sessionId: id, executionId: id, status: "running" };
      const guard = { expectedExecutionId: id };
      store().setConnecting(cwd, tabId, true, guard);
      const shell = ui().terminalShell;
      const appearance = untracked(theme);
      const created = await terminal.createSession({
        cwd, sessionId: id, mode: "command", command, shell, loginShell: ui().terminalLoginShells.includes(shell),
        purpose: { type: "project-action", actionId: action.id, executionId: id },
        themeMode: appearance.metadata.variant === "light" ? "light" : "dark",
        terminalBackground: appearance.colors.surface.background,
        terminalForeground: appearance.colors.syntax.base.foreground,
      });
      const purpose = created.purpose;
      const valid = created.mode === "command" && purpose?.type === "project-action" && purpose.actionId === action.id && purpose.executionId;
      if (!valid || !active() || !ownsExecution(createdRun)) {
        if (runtimeCurrent() && created.sessionId === id) await terminal.close(id, cwd).catch(() => undefined);
        if (!valid) throw new Error(t("projectActions.error.failedToCreateTerminalSession"));
        finishRun(createdRun, true);
        return;
      }
      const host = untracked(hostDirectory) || directory;
      const run = { ...createdRun, sessionId: created.sessionId, executionId: purpose.executionId };
      const auto = action.id === AUTO_DISCOVER_ACTION_ID;
      const watch: RunWatch = {
        action, waiting: auto && !template && !forward,
        opened: Boolean(forward || template || !action.autoOpenUrl), offering: false, announced: [], proxiedPorts: [], tail: "",
      };
      watches.set(run.executionId, watch);
      store().setTabPurpose(cwd, tabId, purpose);
      store().setTabSessionId(cwd, tabId, created.sessionId, { expectedExecutionId: run.executionId, mode: "command" });
      followTabs();
      if (!auto && !template && ui().terminalOpenOnProjectAction) revealTerminal(host, cwd);
      if (watch.waiting && watches.has(run.executionId)) {
        watch.timeout = setTimeout(() => {
          if (!active() || !ownsExecution(run) || watch.opened) return;
          watch.waiting = false;
          bump();
          store().setActiveTab(cwd, tabId);
          revealTerminal(host, cwd);
        }, 15000);
      }
      if (forward) {
        updatePreview(run, null, true);
        openExternal(forward);
        toast.success(t("projectActions.toast.openedForwardedUrl"));
      } else if (manual) {
        updatePreview(run, manual, true, true);
        ui().openContextPreview(host, manual);
        toast.success(t("projectActions.toast.openedActionUrl"));
      } else if (failedTemplate || template || forwardSelected) {
        updatePreview(run, null, true);
        toast.error(t(failedTemplate ? "projectActions.error.openUrlTemplateUnresolved" : template
          ? "projectActions.error.invalidCustomUrlFormat" : "projectActions.error.selectedDesktopSshForwardUnavailable"));
      }
    } catch (error) {
      if (createdRun) finishRun(createdRun, true);
      if (active()) toast.error(error instanceof Error ? error.message : t("projectActions.error.failedToRunAction"));
    } finally {
      starting.delete(key);
    }
  };

  const stop = async (action: OpenChamberProjectAction) => {
    const run = liveRun(action);
    if (!active() || !run || run.status === "stopping") return;
    const { directory: cwd, tabId, sessionId, executionId } = run;
    const guard = { expectedExecutionId: executionId };
    store().setTabLifecycle(cwd, tabId, "stopping", guard);
    const exited = watchExit(terminal, run);
    void terminal.sendInput(sessionId, "\x03", cwd).catch(() => undefined);
    const graceful = await exited;
    if (!ownsExecution(run)) return;
    if (!graceful) {
      try {
        if (terminal.forceKill) await terminal.forceKill({ sessionId, cwd });
        else await terminal.close(sessionId, cwd);
      } catch {
        if (ownsExecution(run)) store().setTabLifecycle(cwd, tabId, "running", guard);
        return;
      }
    }
    finishRun(run, !graceful);
  };

  const observe = () => {
    observerCount.update((value) => value + 1);
    return () => observerCount.update((value) => value - 1);
  };
  const openSettings = () => {
    if (!active()) return;
    const state = ui();
    state.setSettingsProjectsSelectedId(project.id);
    state.setSettingsPage("projects");
    state.setSettingsDialogOpen(true);
  };
  const select = (entry: OpenChamberProjectAction) => {
    if (!active()) return;
    selected.set(entry.id);
    const saved = readSelections();
    getSafeStorage().setItem(selectionsKey, JSON.stringify({
      ...saved, [runtime]: { ...saved[runtime], [project.id]: entry.id },
    }));
  };
  const toggle = (entry: OpenChamberProjectAction) => {
    if (liveRun(entry)) void stop(entry);
    else void runAction(entry);
  };

  const relabel = () => {
    const known = untracked(displayActions);
    for (const cwd of directories) {
      for (const tab of store().getDirectoryState(cwd)?.tabs ?? []) {
        if (tab.purpose.type !== "project-action") continue;
        const { actionId } = tab.purpose;
        const action = known.find((entry) => entry.id === actionId);
        if (tab.label !== (action?.name ?? actionId)) store().setTabLabel(cwd, tab.id, action?.name ?? actionId);
        if (tab.iconKey !== (action?.icon || "play")) store().setTabIconKey(cwd, tab.id, action?.icon || "play");
      }
    }
  };
  const unsubscribe = useTerminalStore.subscribe((state, previous) => {
    if (!active() || !directoryKeys.some((key) => state.sessions.get(key) !== previous.sessions.get(key))) return;
    followTabs();
    bump();
  });
  const updated = (event: Event) => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;
    if (detail && typeof detail === "object" && "projectId" in detail && detail.projectId !== project.id) return;
    if (active()) void load().then(() => { if (active()) relabel(); });
  };
  globalThis.addEventListener(PROJECT_ACTIONS_UPDATED_EVENT, updated);
  void load().then(() => { if (active()) relabel(); });
  followTabs();

  const refreshDirectory = (cwd: string) => {
    void list(cwd).then((ok) => { if (ok && active()) relabel(); });
  };
  return {
    observed: () => observerCount() > 0,
    refresh: () => {
      for (const cwd of directories) {
        const pending = listings.get(cwd);
        if (pending) {
          if (refreshQueued.has(cwd)) continue;
          refreshQueued.add(cwd);
          void pending.then(() => {
            refreshQueued.delete(cwd);
            if (active()) refreshDirectory(cwd);
          });
        } else {
          refreshDirectory(cwd);
        }
      }
    },
    dispose: () => {
      disposed = true;
      dismissTrust();
      stopRuntimeListener();
      globalThis.removeEventListener(PROJECT_ACTIONS_UPDATED_EVENT, updated);
      unsubscribe();
      for (const close of streams.values()) close();
      for (const id of watches.keys()) dropWatch(id);
    },
    runner: (): ProjectActionsRunner => {
      version();
      const entries = displayActions();
      const picked = entries.find((action) => action.id === selected());
      const runs = new Map(entries.map((action) => [action.id, liveRun(action)]));
      const runOf = (action: OpenChamberProjectAction) => runs.get(action.id) ?? null;
      const shown = (picked && runOf(picked) ? picked : null) ?? entries.find((action) => runOf(action)) ?? picked ?? entries[0] ?? null;
      return {
        available: true, actions: entries, shown, isLoading: loading(), observe, runOf, select,
        run: (action) => void runAction(action), stop: (action) => void stop(action), toggle, openSettings,
      };
    },
  };
}
