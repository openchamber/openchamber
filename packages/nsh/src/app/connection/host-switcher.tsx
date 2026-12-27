import { cleanup, computed, effect, signal, untracked } from "nsh";
import { DesktopHosts, ServerSwitch } from "openchamber-native";

import { useOpenRemoteInstancesSettings } from "@/components/desktop/useOpenRemoteInstancesSettings";
import { useHostMachines } from "@/components/desktop/useHostMachines";
import { useHostSwitcherRechecks } from "@/hooks/useHostSwitcherRechecks";
import { LOCAL_HOST_ID, withLocalDesktopHost } from "@/lib/desktopCurrentHost";
import { desktopHostsGet, getDesktopHostApiUrl, normalizeHostUrl, redactSensitiveUrl, type DesktopHost } from "@/lib/desktopHosts";
import { getDesktopHostStatusSnapshot, probeDesktopHosts, pruneDesktopHostStatuses, setDesktopHostStatus, subscribeDesktopHostStatuses } from "@/lib/desktopHostStatus";
import { desktopSshInstancesGet, desktopSshStatus, type DesktopSshInstanceStatus } from "@/lib/desktopSsh";
import { useDesktopSshStore } from "@/stores/useDesktopSshStore";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { DesktopHostSwitcherDialog, type DesktopHostSwitcherModal, type DesktopHostSwitcherRow } from "../../ui/desktop-host-switcher";
import type { HostSwitcherProps } from "../../ui/host-switcher-props";
import { toast } from "../../ui/toast";
import { openHostInNewWindow, opensHostWindows, savedHostsVersion } from "./host-actions";
import { serverConnection } from "./server-connection";
import { switchFailure } from "./switch-failure";

type DesktopHostsConfig = Awaited<ReturnType<typeof desktopHostsGet>>;

const CLOSED: DesktopHostSwitcherModal = { open: false, kind: "check", hostId: null, hostLabel: "", phase: "idle", detail: null, error: null };
const EMPTY: DesktopHostsConfig = { hosts: [], defaultHostId: null, initialHostChoiceCompleted: false };

const sshInstances = select(useDesktopSshStore, (state) => state.instances);

const currentHostId = () => serverConnection().host || LOCAL_HOST_ID;

export async function resolveCurrentHost(): Promise<{ label: string; isLocal: boolean }> {
  savedHostsVersion();
  sshInstances();
  const id = untracked(currentHostId);
  if (id === LOCAL_HOST_ID) return { label: "Local", isLocal: true };
  const host = (await desktopHostsGet()).hosts.find((entry) => entry.id === id);
  return { label: redactSensitiveUrl(host?.label.trim() || untracked(serverConnection).server), isLocal: false };
}

export function HostSwitcher(props: HostSwitcherProps) {
  const config = signal<DesktopHostsConfig>(EMPTY);
  const sshIds = signal<ReadonlySet<string>>(new Set());
  const ssh = signal<ReadonlyMap<string, DesktopSshInstanceStatus>>(new Map());
  const statuses = signal(getDesktopHostStatusSnapshot());
  const loading = signal(false);
  const saving = signal(false);
  const error = signal("");
  const switching = signal<string | null>(null);
  const opening = signal<string | null>(null);
  const modal = signal<DesktopHostSwitcherModal>(CLOSED);
  let choice = 0;

  cleanup(subscribeDesktopHostStatuses(() => statuses.set(getDesktopHostStatusSnapshot())));

  const remote = computed(() => config().remoteMachinesBlocked ? [] : config().hosts);
  const hosts = computed(() => withLocalDesktopHost(remote().map((host) => ({ ...host, url: normalizeHostUrl(host.url) || host.url })), config().localOrigin || LOCAL_HOST_ID));
  const plainHosts = computed(() => props.open ? hosts().filter((host) => host.id !== LOCAL_HOST_ID && !sshIds().has(host.id) && !host.relay) : null);

  const readSsh = async () => {
    const list = await desktopSshStatus().catch(() => []);
    ssh.set(new Map(list.map((status) => [status.id, status])));
  };
  const refresh = async () => {
    loading.set(true);
    error.set("");
    try {
      const [next, instances] = await Promise.all([desktopHostsGet(), desktopSshInstancesGet(), readSsh()]);
      pruneDesktopHostStatuses(next.hosts.map((host) => host.id));
      sshIds.set(new Set(instances.instances.map((instance) => instance.id)));
      const listed = new Set(next.hosts.map((host) => host.id));
      const tunnels = instances.instances.filter((instance) => !listed.has(instance.id))
        .map((instance) => ({ id: instance.id, label: instance.nickname || instance.sshParsed?.destination || instance.id, url: "" }));
      config.set({ ...next, hosts: [...next.hosts, ...tunnels] });
    } catch (failure) {
      error.set(failure instanceof Error ? failure.message : t("desktopHostSwitcher.error.failedToLoad"));
      config.set(EMPTY);
    } finally {
      loading.set(false);
    }
  };
  const probe = () => void probeDesktopHosts(untracked(plainHosts) ?? []);

  const drop = () => {
    choice += 1;
    if (untracked(switching) !== null && !untracked(serverConnection).leaving) ServerSwitch.cancel();
    switching.set(null);
    modal.set(CLOSED);
  };
  cleanup(drop);
  effect(() => {
    if (props.open) untracked(() => void refresh().then(probe));
    else untracked(drop);
  });
  useHook(() => useHostSwitcherRechecks(plainHosts(), props.open ? readSsh : null));
  const machineOf = useHook(() => useHostMachines(props.open));

  const choose = async (id: string) => {
    const host = untracked(hosts).find((entry) => entry.id === id);
    if (!host) return;
    const mine = ++choice;
    const label = redactSensitiveUrl(host.label);
    const viaSsh = untracked(sshIds).has(id);
    const asks = !viaSsh && id !== LOCAL_HOST_ID && untracked(statuses).byHostId[id]?.status !== "ok";
    switching.set(id);
    modal.set(asks ? { ...CLOSED, open: true, hostId: id, hostLabel: label } : CLOSED);
    const outcome = await ServerSwitch.switchTo(id);
    if (outcome.status === "switched") {
      props.onHostSwitched?.();
      return;
    }
    if (mine !== choice || outcome.status === "superseded") return;
    switching.set(null);
    const message = switchFailure(outcome, label);
    if (outcome.status === "unreachable" || outcome.status === "wrong-service" || outcome.status === "incompatible") {
      setDesktopHostStatus(id, { status: outcome.status, latencyMs: 0 });
    }
    if (viaSsh) toast.error(t("desktopHostSwitcher.toast.sshFailedToConnect", { host: label }), { description: outcome.detail });
    else {
      modal.set({ ...CLOSED, open: true, hostId: id, hostLabel: label, error: message });
      toast.error(message);
    }
  };

  const openWindow = async (id: string) => {
    if (untracked(opening) !== null) return;
    opening.set(id);
    await openHostInNewWindow(id).finally(() => opening.set(null));
  };

  const setDefault = async (id: string) => {
    const next = id === untracked(config).defaultHostId ? null : id;
    saving.set(true);
    error.set("");
    try {
      DesktopHosts.setDefault(next);
      config.update((held) => ({ ...held, defaultHostId: next }));
    } catch (failure) {
      error.set(failure instanceof Error ? failure.message : t("desktopHostSwitcher.error.failedToSave"));
    } finally {
      saving.set(false);
    }
  };

  const openSettings = useHook(() => useOpenRemoteInstancesSettings(() => props.onOpenChange(false)));
  const row = (host: DesktopHost): DesktopHostSwitcherRow => {
    const local = host.id === LOCAL_HOST_ID;
    const known = statuses().byHostId[host.id];
    return {
      id: host.id,
      label: redactSensitiveUrl(host.label),
      url: local ? config().localOrigin ?? "" : redactSensitiveUrl(getDesktopHostApiUrl(host)),
      local,
      ssh: sshIds().has(host.id),
      relayOnly: Boolean(host.relay) && !normalizeHostUrl(host.url),
      sshPhase: ssh().get(host.id)?.phase,
      probeStatus: local ? "ok" : known?.status ?? null,
      pending: statuses().pendingHostIds.has(host.id),
      latencyMs: known?.latencyMs,
      viaRelay: known?.via === "relay",
      active: host.id === currentHostId(),
      isDefault: host.id === (config().defaultHostId || LOCAL_HOST_ID),
      machine: machineOf()(host),
      opening: opening() === host.id,
    };
  };
  const labelOf = (id: string) => redactSensitiveUrl(hosts().find((host) => host.id === id)?.label ?? "");

  return (
    <DesktopHostSwitcherDialog
      testID={props.testID}
      embedded={props.embedded}
      open={props.open}
      onOpenChange={props.onOpenChange}
      hosts={hosts().map(row)}
      currentLabel={labelOf(currentHostId())}
      defaultLabel={labelOf(config().defaultHostId || LOCAL_HOST_ID)}
      isLoading={loading() && config() === EMPTY}
      isProbing={statuses().isProbing}
      isSaving={saving()}
      switchingHostId={switching()}
      remoteBlocked={config().remoteMachinesBlocked === true}
      error={error()}
      switchModal={modal()}
      hidesOpenInNewWindow={!opensHostWindows()}
      onOpenInNewWindow={(id) => void openWindow(id)}
      sshWindowConnectPending={sshIds().has(opening() ?? "")}
      onRefresh={() => { void readSsh(); probe(); }}
      onSwitch={(id) => void choose(id)}
      onConnectSsh={(id) => void choose(id)}
      onSetDefault={(id) => void setDefault(id)}
      onAddMachine={() => untracked(openSettings)()}
      onSwitchToLocal={() => void choose(LOCAL_HOST_ID)}
      onRetrySwitch={() => {
        const id = untracked(modal).hostId;
        if (id) void choose(id);
      }}
      onCancelSwitch={drop}
      onSwitchModalClose={() => modal.set(CLOSED)}
    />
  );
}
