import { computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { copyTextToClipboard } from "@/lib/clipboard";
import { desktopSshLogs, desktopSshLogsClear } from "@/lib/desktopSsh";
import type { DesktopSshInstance, DesktopSshPortForward, DesktopSshPortForwardType } from "@/lib/desktopSsh";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import { openExternalUrl } from "@/lib/url";
import { useDurationTickerNow } from "@/hooks/useDurationTicker";
import { useDesktopSshStore } from "@/stores/useDesktopSshStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../../lib/i18n";
import type { I18nKey } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { SshAccess } from "../../ui/remote-instances-page";
import type { SshEditorData, SshForward, SshGroup, SshItem } from "../../ui/ssh-instance-editor";
import { toast } from "../../ui/toast";
import { useSshConfirmation } from "../../ui/use-ssh-confirmation";

const STUCK_AFTER_MS = 12_000;
const LOG_LINES = 600;
const CONNECTING = new Set(["config_resolved", "auth_check", "master_connecting", "remote_probe", "installing", "updating", "server_detecting", "server_starting", "forwarding"]);

const PHASE_KEYS = new Map<string, I18nKey>(Object.entries({
  config_resolved: "settings.remoteInstances.page.phase.resolvingConfiguration",
  auth_check: "settings.remoteInstances.page.phase.checkingAuth",
  master_connecting: "settings.remoteInstances.page.phase.establishingSsh",
  remote_probe: "settings.remoteInstances.page.phase.probingRemote",
  installing: "settings.remoteInstances.page.phase.installingOpenChamber",
  updating: "settings.remoteInstances.page.phase.updatingOpenChamber",
  server_detecting: "settings.remoteInstances.page.phase.detectingServer",
  server_starting: "settings.remoteInstances.page.phase.startingServer",
  forwarding: "settings.remoteInstances.page.phase.forwardingPorts",
  degraded: "settings.remoteInstances.page.phase.reconnecting",
} satisfies Record<string, I18nKey>));

const FORWARD_TYPES = {
  local: { label: "settings.remoteInstances.page.forwardType.local", hint: "settings.remoteInstances.page.forwardTypeDescription.local" },
  remote: { label: "settings.remoteInstances.page.forwardType.remote", hint: "settings.remoteInstances.page.forwardTypeDescription.remote" },
  dynamic: { label: "settings.remoteInstances.page.forwardType.dynamic", hint: "settings.remoteInstances.page.forwardTypeDescription.dynamic" },
} satisfies Record<DesktopSshPortForwardType, { label: I18nKey; hint: I18nKey }>;
const ENDS = {
  localTarget: ["Local target", "Local host and port on your machine that receives traffic from remote -R listener."],
  localListen: ["Local listen", "Local host and port where this forward listens on your machine."],
  remoteListen: ["Remote listen", "Remote host and port where SSH creates the -R listener."],
  remoteTarget: ["Remote target", "Remote host and port that receives traffic from local -L listener."],
} as const;

type State = "idle" | "connecting" | "ready" | "error";
const stateOf = (phase?: string): State =>
  phase === "ready" ? "ready" : phase === "error" ? "error" : phase === "degraded" || (phase && CONNECTING.has(phase)) ? "connecting" : "idle";
const STATE_KEYS = {
  ready: "settings.remoteInstances.page.state.ready",
  connecting: "settings.remoteInstances.page.state.connecting",
  error: "settings.remoteInstances.page.state.problem",
  idle: "settings.remoteInstances.page.state.notConnected",
} satisfies Record<State, I18nKey>;
const TONES = { ready: "success", connecting: "warning", error: "error", idle: "idle" } as const;

export const sshStateText = (phase?: string): string => translate(STATE_KEYS[stateOf(phase)]);

const phaseText = (phase?: string): string | undefined => {
  const key = phase && PHASE_KEYS.get(phase);
  return key ? translate(key) : undefined;
};

type Remedy = "uiPassword" | "localPort" | "noRuntime" | "noOpencode" | "externalPort";
export function errorRemedy(detail: string): Remedy | null {
  const text = detail.toLowerCase();
  if (text.includes("ui authentication") || text.includes("ui password")) return "uiPassword";
  if (text.includes("already in use") || text.includes("eaddrinuse")) return "localPort";
  if (text.includes("neither bun nor npm")) return "noRuntime";
  if (text.includes("opencode cli is not installed")) return "noOpencode";
  return text.includes("preferred remote openchamber port") ? "externalPort" : null;
}

const messageOf = <T,>(failure: T) => failure instanceof Error ? failure.message : String(failure);
const isPortInUse = <T,>(failure: T) => /address already in use|eaddrinuse|port already in use/i.test(messageOf(failure));
const randomPort = () => Math.floor(20000 + Math.random() * 30000);
const newId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const port = (value?: number) => value === undefined ? undefined : Math.max(1, Math.min(65535, Math.round(value)));
const chosenPort = (value: number) => Number.isFinite(value) && value > 0 ? value : undefined;
const endpoint = (host: string | undefined, at: number | undefined) => {
  const name = host?.trim();
  return `${!name || name === "127.0.0.1" || name === "::1" ? "localhost" : name}:${at || 0}`;
};
const browserHost = (host: string | undefined) => {
  const name = host?.trim();
  return !name || name === "0.0.0.0" || name === "::" ? "127.0.0.1" : name;
};

export function formatLogLine(line: string): string {
  const match = /^\[(\d{10,})\]\s*(?:\[([A-Z]+)\]\s*)?(.*)$/.exec(line);
  return match ? `[${new Date(Number(match[1])).toISOString()}] [${match[2] ?? "INFO"}] ${match[3]}` : line;
}

export function normalizeForSave(instance: DesktopSshInstance): DesktopSshInstance {
  const { bindHost } = instance.localForward;
  return {
    ...instance,
    sshCommand: instance.sshCommand.trim(),
    nickname: instance.nickname?.trim() || undefined,
    connectionTimeoutSec: Math.max(5, Math.min(240, Math.round(instance.connectionTimeoutSec || 60))),
    localForward: {
      ...instance.localForward,
      bindHost: bindHost === "localhost" || bindHost === "0.0.0.0" ? bindHost : "127.0.0.1",
      preferredLocalPort: port(instance.localForward.preferredLocalPort),
    },
    remoteOpenchamber: { ...instance.remoteOpenchamber, preferredPort: port(instance.remoteOpenchamber.preferredPort) },
    portForwards: instance.portForwards.map((forward) => ({
      ...forward,
      localHost: forward.localHost?.trim() || "127.0.0.1",
      localPort: port(forward.localPort),
      remoteHost: forward.remoteHost?.trim(),
      remotePort: port(forward.remotePort),
    })),
  };
}

export function missingSetting(instance: DesktopSshInstance): I18nKey | null {
  const { mode, preferredPort, bindHost } = instance.remoteOpenchamber;
  if (mode === "external" && !preferredPort) return "settings.remoteInstances.page.validation.externalPortRequired";
  const exposed = mode === "managed" && bindHost === "0.0.0.0";
  return exposed && !instance.auth.openchamberPassword?.value?.trim() ? "settings.remoteInstances.page.validation.remoteLanNeedsPassword" : null;
}

const forwardTitle = (forward: DesktopSshPortForward) => {
  const local = `${forward.localHost || "127.0.0.1"}:${forward.localPort || 0}`;
  const remote = `${forward.remoteHost || "127.0.0.1"}:${forward.remotePort || 0}`;
  return forward.type === "dynamic" ? local : forward.type === "remote" ? `${remote} -> ${local}` : `${local} -> ${remote}`;
};

export type SshServersOptions = { reloadServers: () => Promise<void>; removeServer: (id: string) => Promise<void>; openServer: (id: string) => Promise<void> };

export function sshServers(options: SshServersOptions): Accessor<SshAccess> {
  const store = useDesktopSshStore.getState;
  const instances = select(useDesktopSshStore, (state) => state.instances);
  const statuses = select(useDesktopSshStore, (state) => state.statusesById);
  const candidates = select(useDesktopSshStore, (state) => state.importCandidates);
  const importsLoading = select(useDesktopSshStore, (state) => state.isImportsLoading);
  const isSaving = select(useDesktopSshStore, (state) => state.isSaving);
  const storeError = select(useDesktopSshStore, (state) => state.error);
  const selectedId = select(useUIStore, (state) => state.settingsRemoteInstancesSelectedId);
  const selectId = (id: string | null) => useUIStore.getState().setSettingsRemoteInstancesSelectedId(id);
  const { confirm, dialog } = useSshConfirmation(selectedId);

  const selected = computed(() => instances().find((instance) => instance.id === selectedId()) ?? null);
  const draft = signal<DesktopSshInstance | null>(null);
  const advancedOpen = signal(false);
  const openForwards = signal<Record<string, boolean>>({});
  const busy = signal<"primary" | "retry" | null>(null);
  const logs = signal<{ open: boolean; loading: boolean; error?: string; lines: string[] }>({ open: false, loading: false, lines: [] });
  const pattern = signal<{ host: string | null; destination: string; creating: boolean }>({ host: null, destination: "", creating: false });

  effect(() => { untracked(() => { void store().load(); void store().loadImports(); }); });
  effect(() => { draft.set(selected()); });
  effect(() => {
    const id = selectedId();
    advancedOpen.set(false);
    if (!id) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void store().refreshStatuses();
    }, 2_000);
    return () => clearInterval(interval);
  });

  const status = computed(() => {
    const id = selectedId();
    return id ? statuses()[id] : undefined;
  });
  const reconnecting = computed(() => status()?.phase === "degraded");
  const now = useHook(() => useDurationTickerNow(reconnecting()));
  const stuck = computed(() => reconnecting() && now() - (status()?.updatedAtMs ?? 0) > STUCK_AFTER_MS);

  const update = (change: (current: DesktopSshInstance) => DesktopSshInstance) => draft.update((current) => current && change(current));
  const updateRemote = (change: Partial<DesktopSshInstance["remoteOpenchamber"]>) => update((current) => ({ ...current, remoteOpenchamber: { ...current.remoteOpenchamber, ...change } }));
  const updateLocal = (change: Partial<DesktopSshInstance["localForward"]>) => update((current) => ({ ...current, localForward: { ...current.localForward, ...change } }));
  const updateSecret = (kind: "sshPassword" | "openchamberPassword", value: string) => update((current) => ({
    ...current,
    auth: { ...current.auth, [kind]: { enabled: value.trim().length > 0, value, store: current.auth[kind]?.store ?? "never" } },
  }));

  const create = async (sshCommand: string, nickname: string): Promise<boolean> => {
    const id = newId("ssh");
    try {
      await store().createFromCommand(id, sshCommand, nickname || t("settings.remoteInstances.sidebar.newSshInstanceName"));
      await options.reloadServers();
      selectId(id);
      toast.success(t("settings.remoteInstances.page.toast.instanceCreated"));
      return true;
    } catch (failure) {
      toast.error(t("settings.remoteInstances.sidebar.toast.createFailed"), { description: messageOf(failure) });
      return false;
    }
  };

  const createFromPattern = async () => {
    const { host, destination, creating } = untracked(pattern);
    if (!host || creating) return;
    if (!destination.trim()) {
      toast.error(t("settings.remoteInstances.page.toast.destinationRequired"));
      return;
    }
    pattern.update((current) => ({ ...current, creating: true }));
    const created = await create(`ssh ${destination.trim()}`, host);
    pattern.set(created ? { host: null, destination: "", creating: false } : { host, destination, creating: false });
  };

  const askToKeep = async (instance: DesktopSshInstance, kind: "sshPassword" | "openchamberPassword", question: I18nKey): Promise<DesktopSshInstance | null> => {
    const secret = instance.auth[kind];
    if (!secret?.enabled || !secret.value?.trim() || secret.store === "settings") return instance;
    const keep = await confirm(question);
    if (keep === null) return null;
    const answered = keep ? { ...secret, store: "settings" as const } : { enabled: secret.enabled, store: "never" as const };
    return { ...instance, auth: { ...instance.auth, [kind]: answered } };
  };

  const save = async () => {
    const current = untracked(draft);
    if (!current) return;
    const normalized = normalizeForSave(current);
    if (!normalized.sshCommand) {
      toast.error(t("settings.remoteInstances.page.toast.sshCommandRequired"));
      return;
    }
    const missing = missingSetting(normalized);
    if (missing) {
      toast.error(translate(missing));
      advancedOpen.set(true);
      return;
    }
    if (normalized.localForward.bindHost === "0.0.0.0" && !await confirm("settings.remoteInstances.page.confirm.bindAllInterfaces")) return;
    const asked = await askToKeep(normalized, "sshPassword", "settings.remoteInstances.page.confirm.storeSshPasswordPlaintext");
    const ready = asked && await askToKeep(asked, "openchamberPassword", "settings.remoteInstances.page.confirm.storeUiPasswordPlaintext");
    if (!ready) return;
    try {
      await store().upsertInstance(ready);
      toast.success(t("settings.remoteInstances.page.toast.instanceSaved"));
    } catch (failure) {
      toast.error(t("settings.remoteInstances.page.toast.saveFailed"), { description: messageOf(failure) });
    }
  };

  const connectOnRandomPort = async (instance: DesktopSshInstance) => {
    await store().upsertInstance({ ...instance, localForward: { ...instance.localForward, preferredLocalPort: randomPort() } });
    await store().connect(instance.id);
    toast.success(t("settings.remoteInstances.sidebar.toast.retriedWithRandomPort"));
  };
  const connect = async (instance: DesktopSshInstance) => {
    try {
      await store().connect(instance.id);
    } catch (failure) {
      if (!isPortInUse(failure) || !await confirm("settings.remoteInstances.sidebar.confirm.localPortInUseRetry", "settings.remoteInstances.sidebar.actions.retry")) throw failure;
      await connectOnRandomPort(instance);
    }
  };
  const act = async (kind: "primary" | "retry", failed: I18nKey, work: () => Promise<void>) => {
    busy.set(kind);
    try {
      await work();
    } catch (failure) {
      toast.error(translate(failed), { description: messageOf(failure) });
    } finally {
      busy.set(null);
    }
  };

  const remove = async (id: string) => {
    if (!await confirm("settings.remoteInstances.page.confirm.removeInstance", "settings.remoteInstances.sidebar.actions.remove")) return;
    try {
      await store().removeInstance(id);
      await options.removeServer(id);
      selectId(null);
      toast.success(t("settings.remoteInstances.page.toast.instanceRemoved"));
    } catch (failure) {
      toast.error(t("settings.remoteInstances.page.toast.removeInstanceFailed"), { description: messageOf(failure) });
    }
  };

  const readLogs = async (id: string) => {
    try {
      const lines = (await desktopSshLogs(id, LOG_LINES)).map(formatLogLine);
      if (untracked(selectedId) === id) logs.update((current) => ({ ...current, loading: false, error: undefined, lines }));
    } catch (failure) {
      logs.update((current) => ({ ...current, loading: false, error: messageOf(failure) }));
    }
  };
  const logsOpen = computed(() => logs().open);
  effect(() => {
    const id = selectedId();
    if (!id || !logsOpen()) return;
    untracked(() => {
      logs.update((current) => ({ ...current, loading: true, lines: [] }));
      void readLogs(id);
    });
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void readLogs(id);
    }, 1_000);
    return () => clearInterval(interval);
  });

  const auto = () => t("settings.remoteInstances.page.field.auto");
  const portField = (value: number | undefined, set: (value: number | undefined) => void) =>
    ({ value, min: 1, max: 65535, emptyLabel: auto(), set: (next: number) => set(chosenPort(next)), clear: () => set(undefined) });

  const forwardOf = (forward: DesktopSshPortForward): SshForward => {
    const change = (next: Partial<DesktopSshPortForward>) => update((current) => ({
      ...current,
      portForwards: current.portForwards.map((entry) => entry.id === forward.id ? { ...entry, ...next } : entry),
    }));
    const [localLabel, localHint] = forward.type === "remote" ? ENDS.localTarget : ENDS.localListen;
    const [remoteLabel, remoteHint] = forward.type === "remote" ? ENDS.remoteListen : ENDS.remoteTarget;
    const fields: SshItem[] = [
      {
        id: "type", kind: "select", label: t("settings.remoteInstances.page.field.forwardType"),
        hint: `${t("settings.remoteInstances.page.field.forwardTypeHint")}\n${translate(FORWARD_TYPES[forward.type].hint)}`,
        value: forward.type, choices: (["local", "remote", "dynamic"] as const).map((value) => ({ value, title: translate(FORWARD_TYPES[value].label) })),
        set: (value) => change({ type: value === "remote" || value === "dynamic" ? value : "local" }),
      },
      {
        id: "local", kind: "endpoint", label: localLabel, hint: localHint, host: forward.localHost || "127.0.0.1",
        hostPlaceholder: t("settings.remoteInstances.page.field.localHostPlaceholder"), setHost: (localHost) => change({ localHost }),
        port: portField(forward.localPort, (localPort) => change({ localPort })),
      },
    ];
    if (forward.type !== "dynamic") fields.push({
      id: "remote", kind: "endpoint", label: remoteLabel, hint: remoteHint, host: forward.remoteHost ?? "",
      hostPlaceholder: t("settings.remoteInstances.page.field.remoteHostPlaceholder"), setHost: (remoteHost) => change({ remoteHost }),
      port: portField(forward.remotePort, (remotePort) => change({ remotePort })),
    });
    const localUrl = forward.type === "local" && forward.localPort ? `http://${browserHost(forward.localHost)}:${forward.localPort}` : null;
    return {
      id: forward.id, title: forwardTitle(forward), typeLabel: translate(FORWARD_TYPES[forward.type].label), type: forward.type,
      enabled: forward.enabled, setEnabled: (enabled) => change({ enabled }),
      open: openForwards()[forward.id] === true, onOpenChange: (open) => openForwards.update((current) => ({ ...current, [forward.id]: open })),
      remove: () => update((current) => ({ ...current, portForwards: current.portForwards.filter((entry) => entry.id !== forward.id) })),
      fields, local: endpoint(forward.localHost, forward.localPort), remote: endpoint(forward.remoteHost, forward.remotePort),
      openLocal: localUrl ? () => void openExternalUrl(localUrl).then((opened) => {
        if (!opened) toast.error(t("settings.remoteInstances.page.toast.openLocalEndpointFailed"));
      }) : undefined,
    };
  };

  const summary = (current: DesktopSshInstance): SshGroup => ({
    id: "instance", title: t("settings.remoteInstances.page.section.instance"), info: t("settings.remoteInstances.page.section.instanceDescription"),
    fields: [
      { id: "command", kind: "text", wide: true, label: t("settings.remoteInstances.page.field.sshCommand"), placeholder: t("settings.remoteInstances.page.field.sshCommandPlaceholder"), value: current.sshCommand, set: (sshCommand) => update((entry) => ({ ...entry, sshCommand })) },
      { id: "nickname", kind: "text", label: t("settings.remoteInstances.page.field.nickname"), placeholder: t("settings.remoteInstances.page.field.nicknamePlaceholder"), value: current.nickname ?? "", set: (nickname) => update((entry) => ({ ...entry, nickname })) },
      {
        id: "mode", kind: "select", label: t("settings.remoteInstances.page.field.mode"), hint: t("settings.remoteInstances.page.field.modeHint"), value: current.remoteOpenchamber.mode,
        choices: [{ value: "managed", title: t("settings.remoteInstances.page.field.modeManaged") }, { value: "external", title: t("settings.remoteInstances.page.field.modeExternal") }],
        set: (mode) => updateRemote({ mode: mode === "external" ? "external" : "managed" }),
      },
    ],
  });

  const remoteServer = (current: DesktopSshInstance): SshGroup => {
    const remote = current.remoteOpenchamber;
    const exposed = remote.bindHost === "0.0.0.0";
    const managed: SshItem[] = [
      {
        id: "install", kind: "select", label: t("settings.remoteInstances.page.field.installMethod"), hint: t("settings.remoteInstances.page.field.installMethodHint"), value: remote.installMethod,
        choices: [{ value: "auto", title: t("settings.remoteInstances.page.field.installMethodAuto") }, { value: "bun", title: "bun" }, { value: "npm", title: "npm" }],
        set: (method) => updateRemote({ installMethod: method === "npm" || method === "bun" ? method : "auto" }),
      },
      {
        id: "lan", kind: "switch", label: t("settings.remoteInstances.page.field.remoteLanAccess"), hint: t("settings.remoteInstances.page.field.remoteLanAccessHint"),
        warning: exposed ? t("settings.remoteInstances.page.field.remoteLanAccessWarning") : undefined, value: exposed, set: (on) => updateRemote({ bindHost: on ? "0.0.0.0" : "127.0.0.1" }),
      },
      { id: "keep", kind: "switch", label: t("settings.remoteInstances.page.field.keepServerRunning"), hint: t("settings.remoteInstances.page.field.keepServerRunningHint"), value: remote.keepRunning, set: (keepRunning) => updateRemote({ keepRunning }) },
    ];
    return {
      id: "remote", title: t("settings.remoteInstances.page.section.remoteServer"), info: t("settings.remoteInstances.page.section.remoteServerDescription"),
      fields: [
        { id: "port", kind: "number", label: t("settings.remoteInstances.page.field.preferredRemotePort"), hint: t("settings.remoteInstances.page.field.preferredRemotePortHint"), ...portField(remote.preferredPort, (preferredPort) => updateRemote({ preferredPort })) },
        ...(remote.mode === "managed" ? managed : []),
      ],
    };
  };

  const chooseBindHost = async (value: string) => {
    if (value === "0.0.0.0" && !await confirm("settings.remoteInstances.page.confirm.bindAllInterfaces")) return;
    updateLocal({ bindHost: value === "localhost" || value === "0.0.0.0" ? value : "127.0.0.1" });
  };
  const tunnel = (current: DesktopSshInstance): SshGroup => {
    const { bindHost, preferredLocalPort } = current.localForward;
    return {
      id: "tunnel", title: t("settings.remoteInstances.page.section.mainTunnel"), info: t("settings.remoteInstances.page.section.mainTunnelDescription"),
      fields: [
        {
          id: "bind", kind: "select", label: t("settings.remoteInstances.page.field.bindHost"), hint: t("settings.remoteInstances.page.field.bindHostHint"), minWidth: "min-w-[240px]", value: bindHost,
          choices: [
            { value: "127.0.0.1", title: t("settings.remoteInstances.page.field.bindHostOption.loopback") },
            { value: "localhost", title: t("settings.remoteInstances.page.field.bindHostOption.localhost") },
            { value: "0.0.0.0", title: t("settings.remoteInstances.page.field.bindHostOption.lan") },
          ],
          set: (value) => void chooseBindHost(value),
        },
        {
          id: "port", kind: "number", label: t("settings.remoteInstances.page.field.preferredLocalPort"), hint: t("settings.remoteInstances.page.field.preferredLocalPortHint"),
          ...portField(preferredLocalPort, (value) => updateLocal({ preferredLocalPort: value })),
          shuffle: { label: t("settings.remoteInstances.page.actions.pickRandomPort"), press: () => updateLocal({ preferredLocalPort: randomPort() }) },
        },
      ],
      preview: {
        caption: t("settings.remoteInstances.page.tunnelPreview.caption"),
        text: `${bindHost}:${preferredLocalPort || "auto"} → ${current.sshParsed?.destination || current.nickname || "remote"}:${current.remoteOpenchamber.preferredPort || "auto"}`,
      },
    };
  };

  const authentication = (current: DesktopSshInstance): SshGroup => {
    const isManaged = current.remoteOpenchamber.mode === "managed";
    const exposed = isManaged && current.remoteOpenchamber.bindHost === "0.0.0.0";
    const password = current.auth.openchamberPassword?.value ?? "";
    return {
      id: "auth", title: t("settings.remoteInstances.page.section.authentication"), info: t("settings.remoteInstances.page.section.authenticationDescription"),
      fields: [
        { id: "ssh-password", kind: "text", masked: true, label: t("settings.remoteInstances.page.field.sshPasswordOptional"), hint: t("settings.remoteInstances.page.field.sshPasswordHint"), placeholder: t("settings.remoteInstances.page.field.sshPasswordPlaceholder"), value: current.auth.sshPassword?.value ?? "", set: (value) => updateSecret("sshPassword", value) },
        {
          id: "ui-password", kind: "text", masked: true,
          label: t(exposed ? "settings.remoteInstances.page.field.uiPasswordRequired" : "settings.remoteInstances.page.field.uiPasswordOptional"),
          hint: t(isManaged ? "settings.remoteInstances.page.field.uiPasswordHintManaged" : "settings.remoteInstances.page.field.uiPasswordHintExternal"),
          placeholder: t("settings.remoteInstances.page.field.uiPasswordPlaceholder"), value: password,
          error: exposed && !password.trim() ? t("settings.remoteInstances.page.field.uiPasswordMissingForLan") : undefined,
          set: (value) => updateSecret("openchamberPassword", value),
        },
      ],
    };
  };

  const problem = (): SshEditorData["error"] => {
    const detail = status()?.phase === "error" ? status()?.detail : undefined;
    if (!detail) return undefined;
    const remedy = errorRemedy(detail);
    if (remedy === "noRuntime") return { detail, hint: t("settings.remoteInstances.page.error.hint.noRuntime") };
    if (remedy === "noOpencode") return { detail, hint: t("settings.remoteInstances.page.error.hint.noOpencode") };
    if (remedy === "localPort") return { detail, remedy: { label: t("settings.remoteInstances.page.error.action.pickRandomPort"), press: () => {
      const instance = untracked(selected);
      if (instance) void act("primary", "settings.remoteInstances.page.toast.connectFailed", () => connectOnRandomPort(instance));
    } } };
    if (!remedy) return { detail };
    return { detail, remedy: { label: t(remedy === "uiPassword" ? "settings.remoteInstances.page.error.action.setUiPassword" : "settings.remoteInstances.page.error.action.setRemotePort"), press: () => advancedOpen.set(true) } };
  };

  const editor = computed((): SshEditorData | null => {
    const current = draft();
    const instance = selected();
    if (!current || !instance) return null;
    const phase = status()?.phase;
    const state = stateOf(phase);
    const isReady = state === "ready";
    const connecting = state === "connecting" && !reconnecting();
    const canDisconnect = isReady || state === "connecting";
    const localUrl = status()?.localUrl;
    const primary = () => {
      const missing = canDisconnect ? null : missingSetting(current);
      if (missing) {
        toast.error(translate(missing));
        advancedOpen.set(true);
        return;
      }
      const failed = !canDisconnect ? "settings.remoteInstances.page.toast.connectFailed" : isReady ? "settings.remoteInstances.page.toast.disconnectFailed" : "settings.remoteInstances.page.toast.cancelConnectionFailed";
      void act("primary", failed, () => canDisconnect ? store().disconnect(current.id) : connect(instance));
    };
    return {
      title: current.nickname?.trim() || current.sshParsed?.destination || current.id,
      state: sshStateText(phase),
      phase: state === "connecting" ? phaseText(phase) : undefined,
      tone: TONES[state],
      reconnectLabel: stuck() ? t("settings.remoteInstances.page.status.reconnectStale") : undefined,
      localUrl,
      primaryLabel: t(isReady ? "settings.remoteInstances.sidebar.actions.disconnect" : canDisconnect ? "settings.remoteInstances.page.actions.cancel" : "settings.remoteInstances.sidebar.actions.connect"),
      primaryDisabled: busy() !== null,
      canDisconnect,
      onPrimary: primary,
      retryLabel: t(connecting ? "settings.remoteInstances.page.actions.connecting" : !reconnecting() ? "settings.remoteInstances.sidebar.actions.retry" : stuck() ? "settings.remoteInstances.page.actions.reconnectNow" : "settings.remoteInstances.page.actions.reconnecting"),
      retryDisabled: busy() !== null || !(state === "error" || state === "idle" || stuck()),
      retrySpinning: connecting || (reconnecting() && !stuck()),
      onRetry: () => void act("retry", "settings.remoteInstances.page.toast.retryFailed", async () => {
        if (!untracked(reconnecting)) return store().retry(current.id);
        await store().disconnect(current.id);
        await connect(instance);
      }),
      error: problem(),
      onRemove: () => void remove(current.id),
      summary: summary(current),
      general: [{ id: "timeout", kind: "number", label: t("settings.remoteInstances.page.field.connectionTimeoutSeconds"), min: 5, max: 240, value: current.connectionTimeoutSec, set: (value) => { if (Number.isFinite(value)) update((entry) => ({ ...entry, connectionTimeoutSec: value })); } }],
      advanced: [remoteServer(current), tunnel(current), authentication(current)],
      advancedOpen: advancedOpen(),
      onAdvancedOpenChange: advancedOpen.set,
      forwards: current.portForwards.map(forwardOf),
      onAddForward: () => {
        const id = newId("forward");
        update((entry) => ({ ...entry, portForwards: [...entry.portForwards, { id, enabled: true, type: "local", localHost: "127.0.0.1", localPort: randomPort(), remoteHost: "127.0.0.1", remotePort: 80 }] }));
        openForwards.update((entry) => ({ ...entry, [id]: true }));
      },
      saving: isSaving(),
      dirty: JSON.stringify(current) !== JSON.stringify(instance),
      onSave: () => void save(),
      saveError: storeError() ?? undefined,
      copyLocalUrl: localUrl ? () => void copyTextToClipboard(localUrl).then(({ ok }) => { if (ok) toast.success(t("settings.remoteInstances.page.toast.localUrlCopied")); }) : undefined,
      openLocalUrl: localUrl ? () => void options.openServer(current.id) : undefined,
      logs: {
        ...logs(),
        onOpen: (open) => logs.update((entry) => ({ ...entry, open })),
        copy: () => {
          const text = untracked(logs).lines.join("\n");
          if (!text.trim()) toast.error(t("settings.remoteInstances.page.toast.noLogsToCopy"));
          else void copyTextToClipboard(text).then(({ ok }) => { if (ok) toast.success(t("settings.remoteInstances.page.toast.logsCopied")); });
        },
        clear: () => void desktopSshLogsClear(current.id).then(() => {
          logs.update((entry) => ({ ...entry, lines: [] }));
          toast.success(t("settings.remoteInstances.page.toast.logsCleared"));
        }).catch((failure) => toast.error(t("settings.remoteInstances.page.toast.clearLogsFailed"), { description: messageOf(failure) })),
      },
    };
  });

  return computed((): SshAccess => ({
    importsLoading: importsLoading(),
    candidates: candidates(),
    search: (query) => rankByQuery(candidates(), query, (candidate) => [candidate.host, candidate.sshCommand]),
    useCandidate: (host, isPattern) => {
      if (isPattern) pattern.set({ host, destination: host.trim().replace(/\*/g, "host").replace(/\?/g, "x") || "user@host", creating: false });
      else void create(`ssh ${host}`, host);
    },
    saving: isSaving(),
    create,
    editorOf: (id) => id === selectedId() ? editor() : null,
    confirmation: dialog,
    pattern: {
      ...pattern(),
      setDestination: (destination) => pattern.update((current) => ({ ...current, destination })),
      create: () => void createFromPattern(),
      close: () => { if (!untracked(pattern).creating) pattern.set({ host: null, destination: "", creating: false }); },
    },
  }));
}
