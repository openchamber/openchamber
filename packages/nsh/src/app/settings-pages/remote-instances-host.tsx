import { computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";
import { machineErrorText, machineRequestErrorText } from "@/components/sections/machines/machine-error";
import { browserCanOpen, machineDetails, machineNotice, visibleProjects } from "@/components/sections/machines/machine-row-text";
import { useAccountWindows } from "@/components/sections/machines/useAccountWindows";
import { allowHubAgents } from "@/components/sections/remote-instances/hubAgents";
import type { PairingTransportOptions } from "@/components/sections/remote-instances/pairingTransport";
import { useDeviceClientAuth } from "@/components/sections/remote-instances/useDeviceClientAuth";
import { getProjectLabel } from "@/components/session/sidebar/projects/sessionProjectListActions";
import { useAccountMachineSource } from "@/hooks/useAccountMachineSource";
import { useAccountMachineLists } from "@/hooks/useAccountMachines";
import { useAccountStorage } from "@/hooks/useAccountStorage";
import { useAgentSlots } from "@/hooks/useAgentSlots";
import { useAutoIncludesLocal } from "@/hooks/useAutoIncludesLocal";
import { revealMachineCheckout } from "@/hooks/useMachineCheckoutNavigation";
import { useMachineAccess } from "@/hooks/useMachineAccess";
import { useMachineAccountJob } from "@/hooks/useMachineAccountJob";
import { useMachineList } from "@/hooks/useMachineList";
import { useMachineUpdate, useRequestMachineUpdate } from "@/hooks/useMachineUpdate";
import { usePreviewDomain } from "@/hooks/usePreviewDomain";
import { useProjectsFolderSetting } from "@/hooks/useProjectsFolderSetting";
import type { PendingPairingRecord, RemoteClientRecord } from "@/lib/api/types";
import { isDesktopShell } from "@/lib/desktop";
import { normalizeHostUrl } from "@/lib/desktopHosts";
import { machineGuestChatPermissions, setMachineGuestChatPermission } from "@/lib/guests/machine-client";
import { useI18n } from "@/lib/i18n/useI18n";
import { locationOf, machinePathOf } from "@/lib/locations/location";
import { cancelMachineAccountJob } from "@/lib/locations/machine-work-api";
import { matchSidebarHubProject } from "@/lib/locations/matchSidebarHubProject";
import { addMachine, MachineRequestError, removeMachine, retryMachine, unbindSatelliteProject, updateMachine } from "@/lib/locations/nodes-api";
import type { Machine } from "@/lib/locations/nodes-api";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { pageWindow } from "@/lib/pageWindow";
import { normalizePath } from "@/lib/pathNormalization";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "@/lib/runtime-switch";
import { isLoopbackHttpUrl, openExternalUrl } from "@/lib/url";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { toast } from "../../ui/toast";
import type { MachineAccountDialogProps } from "../../ui/machine-account-dialog";
import type { MachineLocalProject, MachineRowProps, MachineRowUpdate } from "../../ui/machine-row";
import { RemoteInstancesPage } from "../../ui/remote-instances-page";
import { desktopServers } from "./desktop-servers";
import { sshServers } from "./ssh-servers";
import { pairingQrImage } from "./tunnel-qr";

type PairingDialog = { runtimeKey: string; options: PairingTransportOptions | null; startWithPhone: boolean };
type OpenPairing = { id: string; seen: boolean; isCurrent: () => boolean };

const NO_ACCOUNTS: never[] = [];

const opensHere = (url: string) => browserCanOpen(url, pageWindow().location?.hostname ?? "");

function guessedTransports(): PairingTransportOptions {
  const { origin, port: pagePort } = pageWindow().location;
  const server = normalizeHostUrl(getRuntimeApiBaseUrl()) ?? origin;
  const port = new URL(server).port || pagePort;
  return {
    localUrl: port ? `http://127.0.0.1:${port}` : isLoopbackHttpUrl(origin) ? origin : null,
    lanUrl: isLoopbackHttpUrl(server) ? null : server,
    relayAvailable: true,
  };
}

function remoteDevices(runtimeKey: Accessor<string>) {
  const i18n = useHook(() => useI18n());
  const auth = useHook(() => useDeviceClientAuth());
  const clients = signal<RemoteClientRecord[]>([]);
  const pending = signal<PendingPairingRecord[]>([]);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const pairing = signal<PairingDialog | null>(null);
  let read = 0;
  let open: OpenPairing | null = null;
  const closePairing = () => { open = null; pairing.set(null); };

  const load = async (silent = false) => {
    const clientAuth = untracked(auth).clientAuth;
    if (!clientAuth) return;
    const isCurrent = captureRuntimeInstance();
    const mine = ++read;
    if (!silent) { loading.set(true); error.set(null); }
    try {
      const [listed, waiting] = await Promise.all([clientAuth.listClients(), clientAuth.listPendingPairings().catch(() => null)]);
      if (!isCurrent() || mine !== read) return;
      clients.set(listed);
      if (waiting) pending.set(waiting);
      const current = open;
      if (current?.isCurrent()) {
        if (listed.some((client) => client.pairingId === current.id && !client.revokedAt)) {
          closePairing();
          toast.success(untracked(i18n).t("settings.remoteInstances.clientAuth.addDevice.connectedToast"));
        } else if (waiting?.some((entry) => entry.id === current.id)) {
          current.seen = true;
        } else if (waiting && current.seen) {
          closePairing();
        }
      }
    } catch (failure) {
      if (isCurrent() && mine === read && !silent) error.set(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (isCurrent() && mine === read) loading.set(false);
    }
  };

  effect(() => {
    runtimeKey();
    if (!auth().clientAuth) return;
    void untracked(() => load());
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 5_000);
    return () => clearInterval(interval);
  });

  const transportOptions = async (): Promise<PairingTransportOptions> => {
    const clientAuth = untracked(auth).clientAuth;
    if (clientAuth?.getPairingTransports) {
      try {
        const transports = await clientAuth.getPairingTransports();
        return { localUrl: transports.local, lanUrl: transports.lan, relayAvailable: transports.relayAvailable };
      } catch {
        return guessedTransports();
      }
    }
    return guessedTransports();
  };

  const openPairing = async (startWithPhone = false) => {
    const isCurrent = captureRuntimeInstance();
    const opening: PairingDialog = { runtimeKey: untracked(runtimeKey), options: null, startWithPhone };
    pairing.set(opening);
    const [options] = await Promise.all([transportOptions(), useEnterprisePolicyStore.getState().load()]);
    if (isCurrent() && untracked(pairing) === opening) pairing.set({ ...opening, options });
  };

  const revoke = async (client: RemoteClientRecord) => {
    const clientAuth = untracked(auth).clientAuth;
    if (!clientAuth) return;
    const isCurrent = captureRuntimeInstance();
    error.set(null);
    try {
      await clientAuth.revokeClient(client.id);
      if (!isCurrent()) return;
      read += 1;
      clients.update((list) => list.filter((entry) => entry.id !== client.id && entry.issuedBy !== client.id));
      await load();
    } catch (failure) {
      if (isCurrent()) error.set(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const cancelPending = async (id: string) => {
    const clientAuth = untracked(auth).clientAuth;
    if (!clientAuth) return;
    try {
      await clientAuth.cancelPairing(id);
      pending.update((list) => list.filter((entry) => entry.id !== id));
      await load(true);
    } catch (failure) {
      error.set(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const allowAgents = (hubs: readonly RemoteClientRecord[], allowed: boolean) =>
    void allowHubAgents(hubs, allowed, { clientAuth: untracked(auth).clientAuth, onChanged: () => void load(true), onError: error.set });

  return { auth, clients, pending, loading, error, pairing, openPairing, revoke, cancelPending, allowAgents, closePairing, load,
    created: (id: string) => { open = { id, seen: false, isCurrent: captureRuntimeInstance() }; void load(true); } };
}

function machineUpdate(hub: Accessor<Machine | null>, onMachineChange: (machine: Machine) => void): MachineRowUpdate {
  const state = useHook(() => useMachineUpdate(hub()));
  const request = useHook(() => useRequestMachineUpdate(onMachineChange));
  return { state, request: (machine) => untracked(request)(machine) };
}

function rowProps(t: Accessor<ReturnType<typeof useI18n>["t"]>): (machine: Machine | null) => Partial<MachineRowProps> {
  const nodes = select(useNodesStore, (state) => state.nodes);
  const projects = select(useProjectsStore, (state) => state.projects);
  const localProjects = computed((): MachineLocalProject[] => projects().flatMap((project) => {
    const normalizedPath = normalizePath(project.path);
    return normalizedPath && locationOf(normalizedPath).kind === "local"
      ? [{ id: project.id, label: project.label, normalizedPath, displayLabel: getProjectLabel({ id: project.id, label: project.label, normalizedPath }, null) }]
      : [];
  }));
  return (machine) => {
    const hub = machine?.linked ? machine : null;
    const node = hub ? nodes().get(hub.id) : undefined;
    const locals = localProjects();
    const byPath = new Map(locals.map((project) => [project.normalizedPath, project]));
    const roots = new Set(byPath.keys());
    const checkouts = (node?.projects ?? []).flatMap((checkout) => {
      const root = matchSidebarHubProject(checkout, roots);
      const project = root ? byPath.get(root) : undefined;
      const directory = normalizePath(checkout.directory);
      return project && directory ? [{ directory, machinePath: machinePathOf(directory), project }] : [];
    });
    const direct = machine?.routes.find((route) => route.kind === "direct");
    const translate = t();
    const requestErrorText = (failure: Error) => machineRequestErrorText(translate, failure, "settings.machines.requestFailed");
    return {
      localProjects: locals,
      nodeProjects: node?.projects.map((project) => ({ path: project.path, identity: project.identity ?? null })),
      checkouts,
      hubDetails: hub ? machineDetails(hub, translate) : null,
      notice: machineNotice(machine),
      projects: hub ? visibleProjects(hub) : [],
      canOpenHere: direct?.url ? opensHere(direct.url) : false,
      machineError: machineErrorText(translate, machine?.errorCode, machine?.error ?? null),
      requestErrorText,
      satelliteErrorText: requestErrorText,
      browserCanOpen: opensHere,
      unbindSatelliteProject,
      readChatPermissions: machineGuestChatPermissions,
      resetChatPermission: (machineId, extensionId) => setMachineGuestChatPermission(machineId, extensionId, null),
      machineUpdate,
      retryMachine,
      removeMachine,
      updateMachine,
      revealMachineCheckout,
      openMachineWorkDialog,
      openExternalUrl: (url) => void openExternalUrl(url),
    };
  };
}

function accountDialog(t: Accessor<ReturnType<typeof useI18n>["t"]>): Pick<MachineAccountDialogProps, "accountJob" | "cancelMachineAccountJob" | "openExternalUrl" | "jobErrorText"> {
  return {
    accountJob: (machineId, autoStart) => {
      const state = useHook(() => useMachineAccountJob(machineId, autoStart));
      return computed(() => {
        const { requestError, ...rest } = state();
        return { ...rest, requestErrorText: requestError ? machineRequestErrorText(t(), requestError, "settings.machines.requestFailed").text : null };
      });
    },
    cancelMachineAccountJob: async (machineId) => { await cancelMachineAccountJob(machineId); },
    openExternalUrl,
    jobErrorText: (error) => machineErrorText(t(), error.code, error.message).text,
  };
}

export function RemoteInstancesPageHost(props: { testID?: string; runtimeKey: Accessor<string> }) {
  const i18n = useHook(() => useI18n());
  const policyKnown = select(useEnterprisePolicyStore, (state) => state.status === "known");
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const networkAccessBlocked = select(useEnterprisePolicyStore, (state) => state.networkAccessBlocked);
  const remoteMachines = select(useEnterprisePolicyStore, (state) => state.remoteMachines);
  const accountsAvailable = select(useOpenChamberAccountStore, (state) => state.status?.available === true);
  const accounts = select(useOpenChamberAccountStore, (state) => (state.status?.available ? state.status.accounts : NO_ACCOUNTS));
  const accountKey = computed(() => accounts().map((account) => account.id).join("\n"));
  const accountIds = computed(() => accountKey() ? accountKey().split("\n") : []);
  const lists = useHook(() => useAccountMachineLists(accountIds()));
  const accountWindowFor = useHook(() => useAccountWindows(lists().lists, lists().reload, null));
  const storage = useHook(() => useAccountStorage(accounts().length > 0));
  const machineList = useHook(() => useMachineList());
  const hubOff = () => {
    const failure = machineList().error;
    return failure instanceof MachineRequestError && failure.code === "enterprise_mode";
  };
  const accountSource = useHook(() => useAccountMachineSource(accounts().length > 0 && !hubOff()));
  const access = useHook(() => useMachineAccess(accountsAvailable() && policyKnown() && remoteMachines()));
  const agentSlots = useHook(() => useAgentSlots());
  const autoLocal = useHook(() => useAutoIncludesLocal());
  const projectsFolder = useHook(() => useProjectsFolderSetting());
  const previewDomain = useHook(() => usePreviewDomain());
  const devices = remoteDevices(props.runtimeKey);
  const rowsFor = rowProps(() => i18n().t);
  const accountDialogProps = accountDialog(() => i18n().t);

  const policy = computed(() => ({ known: policyKnown(), remoteMachines: remoteMachines() }));
  const addErrorText = (error: Error) => machineRequestErrorText(untracked(i18n).t, error, "settings.machines.requestFailed");
  const failureText = computed(() => {
    const failure = machineList().error;
    return failure && !hubOff() ? machineRequestErrorText(i18n().t, failure, "settings.machines.loadFailed") : null;
  });
  const machines = computed(() => ({
    policy: policy(),
    accountsAvailable: accountsAvailable(),
    accounts: accounts(),
    accountLists: lists(),
    accountKeys: storage().keys,
    machineList: { machines: machineList().machines, hubOff: hubOff(), failureText: failureText(), applyChange: machineList().applyChange },
    accountSource: accountSource(),
    accountWindowFor: accountWindowFor(),
    rowProps: rowsFor,
    addMachine,
    addErrorText,
    accountDialog: accountDialogProps,
    isMobile: isMobile(),
  }));
  const thisComputer = computed(() => ({
    policy: policy(),
    agentSlots: agentSlots(),
    autoLocal: autoLocal(),
    projectsFolder: projectsFolder(),
    previewDomain: { previewDomain: previewDomain() },
  }));
  const pairing = computed(() => {
    const dialog = devices.pairing();
    return dialog?.runtimeKey === props.runtimeKey()
      ? { options: dialog.options, startWithPhone: dialog.startWithPhone, onClose: devices.closePairing, onCreated: devices.created }
      : undefined;
  });
  const shownDevices = computed(() => {
    const { deviceAuth, clientAuth } = devices.auth();
    if (!deviceAuth || !clientAuth) return undefined;
    return {
      auth: deviceAuth,
      clients: devices.clients(),
      pending: devices.pending(),
      loading: devices.loading(),
      error: devices.error() ?? undefined,
      onRevoke: (client: RemoteClientRecord) => void devices.revoke(client),
      onAllowAgents: devices.allowAgents,
      networkAccessBlocked: networkAccessBlocked(),
      fallbackOrigin: pageWindow().location.origin,
      qrDataUrl: pairingQrImage,
      onCancelPending: (id: string) => void devices.cancelPending(id),
      access: { onChange: () => void devices.load(true), policy: policy(), accountsAvailable: accountsAvailable(), access: access() },
      openPairing: (startWithPhone?: boolean) => void devices.openPairing(startWithPhone),
      pairing: pairing(),
    };
  });

  const isDesktop = isDesktopShell();
  const servers = isDesktop ? desktopServers({
    machines: () => hubOff() ? null : machineList().machines,
    onMachine: (machine) => machineList().applyChange(machine.id, () => machine),
  }) : undefined;
  const ssh = servers && sshServers({ reloadServers: servers.reload, removeServer: servers.remove, openServer: servers.activate });

  return (
    <RemoteInstancesPage
      testID={props.testID}
      runtimeKey={props.runtimeKey()}
      isDesktopShell={isDesktop}
      hosts={servers?.actions}
      ssh={ssh?.()}
      confirmHeaders={servers?.confirmHeaders()}
      remoteMachines={remoteMachines()}
      machines={machines()}
      thisComputer={thisComputer()}
      devices={shownDevices()}
    />
  );
}
