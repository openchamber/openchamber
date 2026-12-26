import { effect, signal, untracked } from "nsh";
import type { Accessor, JSX } from "nsh";

import { machineRequestErrorText } from "@/components/sections/machines/machine-error";
import { desktopWindowControls } from "@/components/sections/remote-instances/desktopWindowControls";
import { useHostProbes } from "@/components/sections/remote-instances/useHostProbes";
import { useRefreshStaleWindows } from "@/hooks/useRefreshStaleWindows";
import { computerConnectLinkRefusalKey, confirmConnectLinkHeaders, invalidConnectLinkKey } from "@/lib/connectLinkHeadersConfirm";
import { parsePairingConnectionPayload } from "@/lib/connectionPayload";
import type { PairingConnectionPayload, PairingEndpointCandidate } from "@/lib/connectionPayload";
import { invokeDesktop } from "@/lib/desktop";
import { LOCAL_HOST_ID } from "@/lib/desktopCurrentHost";
import { desktopHostsGet, desktopOpenNewWindowForHost, desktopPairingRedeemRequest, normalizeHostUrl, redactSensitiveUrl, relayHostDisplayUrl, resolveDesktopHostUrl } from "@/lib/desktopHosts";
import type { DesktopHost, DesktopHostRelay } from "@/lib/desktopHosts";
import { addMachine } from "@/lib/locations/nodes-api";
import type { Machine } from "@/lib/locations/nodes-api";
import { readPairingResponse } from "@/lib/pairingResponse";
import { createRelayTunnelClient } from "@/lib/relay/tunnel-client";
import { fetchBypassingRuntimeBridge } from "@/lib/runtime-fetch";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useDesktopSshStore } from "@/stores/useDesktopSshStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useConfirmRequest } from "../../ui/confirm-dialog";
import type { RemoteHostActions, RemoteHostInput } from "../../ui/remote-instances-page";
import { toast } from "../../ui/toast";
import { activateHost } from "../connection/host-actions";
import { serverConnection } from "../connection/server-connection";
import { sshStateText } from "./ssh-servers";

type HostChange = { id: string } & { [Field in Exclude<keyof DesktopHost, "id">]?: DesktopHost[Field] | null };
type RelayCandidate = Extract<PairingEndpointCandidate, { type: "relay" }>;
type Redeemed = { url: string | null; relay: DesktopHostRelay | null; token: string };

const REDEEM_PATH = "/api/client-auth/pairing/redeem";
const REDEEM_TIMEOUT_MS = 15_000;

const messageOf = <T,>(failure: T) => failure instanceof Error ? failure.message : String(failure);
const sameJson = <T,>(left: T, right: T) => JSON.stringify(left) === JSON.stringify(right);
const relayOf = ({ relayUrl, serverId, hostEncPubJwk }: RelayCandidate): DesktopHostRelay => ({ relayUrl, serverId, hostEncPubJwk });

const originOf = (url: string) => URL.canParse(url) ? new URL(url).origin : url;

const leadsToSamePlace = (host: DesktopHost, url: string, relay: DesktopHostRelay | null): boolean => {
  const saved = host.relay;
  const sameRelay = !relay || (saved?.relayUrl === relay.relayUrl && saved.hostEncPubJwk.x === relay.hostEncPubJwk.x && saved.hostEncPubJwk.y === relay.hostEncPubJwk.y);
  return sameRelay && originOf(host.apiUrl || host.url) === originOf(url);
};

export const isRelayOnlyHost = (host: DesktopHost): boolean => Boolean(host.relay) && !normalizeHostUrl(host.url);

export function requestHeadersOf(headers: RemoteHostInput["headers"]): Record<string, string> | null {
  const named = headers.map(({ name, value }) => [name.trim(), value.trim()] as const)
    .filter(([name, value]) => name && value && name.toLowerCase() !== "authorization");
  return named.length > 0 ? Object.fromEntries(named) : null;
}

export function addressChange(input: RemoteHostInput, existing?: DesktopHost): HostChange {
  const resolved = resolveDesktopHostUrl(input.url);
  if (!resolved) throw new Error(t("desktopHostSwitcher.error.invalidUrl"));
  const url = resolved.persistedUrl;
  const change: HostChange = { id: existing?.id ?? crypto.randomUUID(), label: input.label.trim() || redactSensitiveUrl(url), url, apiUrl: url };
  const clientToken = input.token.trim() || null;
  const requestHeaders = requestHeadersOf(input.headers);
  if (clientToken !== (existing?.clientToken ?? null)) change.clientToken = clientToken;
  if (!sameJson(requestHeaders, existing?.requestHeaders ?? null)) change.requestHeaders = requestHeaders;
  return change;
}

async function redeem(payload: PairingConnectionPayload): Promise<Redeemed> {
  const request = await desktopPairingRedeemRequest(payload);
  let refusal: string | null = null;
  const tokenOf = async (response: Response): Promise<string | null> => {
    const result = await readPairingResponse(response);
    if (result.kind === "success") return result.token;
    if (result.kind === "rejected") refusal = t("desktopHostSwitcher.error.pairingRejected");
    else if (result.kind === "http-error") refusal ??= t("desktopHostSwitcher.error.pairingFailed", { status: result.status });
    else refusal ??= t("desktopHostSwitcher.error.pairingInvalidResponse");
    return null;
  };
  const init = () => ({ ...request, signal: AbortSignal.timeout(REDEEM_TIMEOUT_MS) });
  const direct = payload.candidates.filter((candidate) => candidate.type !== "relay").flatMap((candidate) => normalizeHostUrl(candidate.url) ?? []);
  const relays = payload.candidates.filter((candidate): candidate is RelayCandidate => candidate.type === "relay");
  const relay = relays[0] ? relayOf(relays[0]) : null;
  for (const url of direct) {
    const token = await fetchBypassingRuntimeBridge(`${url}${REDEEM_PATH}`, init()).then(tokenOf).catch(() => null);
    if (token) return { url, relay, token };
  }
  for (const candidate of relays) {
    const tunnel = createRelayTunnelClient({ ...relayOf(candidate), grant: candidate.grant });
    try {
      const token = await tunnel.fetch(REDEEM_PATH, init()).then(tokenOf).catch(() => null);
      if (token) return { url: direct[0] ?? null, relay: relayOf(candidate), token };
    } finally {
      tunnel.close();
    }
  }
  throw new Error(refusal ?? t("mobile.connect.error.unreachable"));
}

export type DesktopServersOptions = {
  machines: Accessor<readonly Machine[] | null>;
  onMachine: (machine: Machine) => void;
};

export type DesktopServers = { actions: RemoteHostActions; reload: () => Promise<void>; remove: (id: string) => Promise<void>; activate: (id: string) => Promise<void>; confirmHeaders: () => JSX.Element };

export function desktopServers(options: DesktopServersOptions): DesktopServers {
  const saved = signal<DesktopHost[]>([]);
  const defaultHostId = signal<string>(LOCAL_HOST_ID);
  const loading = signal(false);
  const sshInstances = select(useDesktopSshStore, (state) => state.instances);
  const sshStatuses = select(useDesktopSshStore, (state) => state.statusesById);
  const sshLoading = select(useDesktopSshStore, (state) => state.isLoading);
  const headers = useConfirmRequest();
  const hosts = memo(() => {
    const listed = new Set(saved().map((host) => host.id));
    const tunnels = sshInstances().filter((instance) => !listed.has(instance.id))
      .map((instance): DesktopHost => ({ id: instance.id, label: instance.nickname?.trim() || instance.sshParsed?.destination || instance.id, url: "" }));
    return [...saved(), ...tunnels];
  }, sameJson);
  const probes = useHook(() => useHostProbes(hosts(), true));

  const read = async () => {
    const config = await desktopHostsGet();
    if (!sameJson(untracked(saved), config.hosts)) saved.set(config.hosts);
    defaultHostId.set(config.defaultHostId || LOCAL_HOST_ID);
  };
  const reload = async () => {
    loading.set(true);
    try {
      await read();
    } catch (failure) {
      toast.error(messageOf(failure));
    } finally {
      loading.set(false);
    }
  };
  const refresh = () => void read().catch(() => undefined);
  const save = async (change: HostChange, isNew: boolean) => {
    const current = (await desktopHostsGet()).hosts.find((host) => host.id === change.id);
    if (!current && !isNew) throw new Error(t("desktopHostSwitcher.error.failedToSave"));
    await invokeDesktop("desktop_host_save", { host: Object.fromEntries(Object.entries({ ...current, ...change }).filter(([, value]) => value !== null && value !== undefined)) });
    await read();
  };
  const remove = async (id: string) => {
    await invokeDesktop("desktop_host_remove", { id });
    await read();
  };
  const setDefault = async (id: string) => {
    await invokeDesktop("desktop_host_default_set", { id });
    await read();
  };
  const activate = async (id: string) => {
    if (await activateHost(id)) useUIStore.getState().setSettingsDialogOpen(false);
  };
  effect(() => { untracked(() => void reload()); });
  useHook(() => useRefreshStaleWindows(options.machines(), hosts(), refresh));

  const current = () => serverConnection().host || LOCAL_HOST_ID;
  const run = (work: Promise<void>) => void work.catch((failure) => toast.error(t("settings.remoteInstances.sidebar.toast.connectFailed"), { description: messageOf(failure) }));

  const pairComputer = async (link: string, payload: PairingConnectionPayload): Promise<boolean> => {
    const refusal = computerConnectLinkRefusalKey(payload);
    if (refusal) throw new Error(translate(refusal));
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      const { node, updated } = await addMachine({ method: "pairing", link });
      if (!isCurrentRuntime()) return false;
      options.onMachine(node);
      if (updated) toast.success(t("settings.machines.renewed", { name: node.name }));
      return true;
    } catch (failure) {
      throw new Error(machineRequestErrorText(translate, failure, "settings.machines.requestFailed").text ?? t("settings.machines.requestFailed"));
    }
  };

  const importLink = async (link: string): Promise<boolean> => {
    const payload = parsePairingConnectionPayload(link);
    if (!payload) throw new Error(translate(invalidConnectLinkKey(link)));
    if (new URLSearchParams(link.split("?", 2)[1]).get("computer") === "1") return pairComputer(link, payload);
    if (!await confirmConnectLinkHeaders(payload, headers.confirm, translate)) return false;
    const { url: directUrl, relay, token } = await redeem(payload);
    const url = directUrl ?? (relay ? relayHostDisplayUrl(relay.serverId) : null);
    if (!url) throw new Error(t("settings.remoteInstances.direct.error.invalidConnectLink"));
    const existing = (await desktopHostsGet()).hosts.find((host) => relay
      ? host.relay?.serverId === relay.serverId
      : !host.relay && normalizeHostUrl(host.apiUrl || host.url) === url);
    const change: HostChange = { id: existing?.id ?? crypto.randomUUID(), label: payload.label || existing?.label || redactSensitiveUrl(url), url, apiUrl: directUrl, clientToken: token };
    if (relay) change.relay = relay;
    if (payload.headers) change.requestHeaders = payload.headers;
    else if (existing?.requestHeaders && !leadsToSamePlace(existing, url, relay)) change.requestHeaders = null;
    await save(change, !existing);
    return true;
  };

  const actions: RemoteHostActions = {
    windows: (edit, selectSsh) => {
      const ssh = useDesktopSshStore.getState();
      const controls = desktopWindowControls({
        t: translate,
        defaultHostId: defaultHostId(),
        currentHostId: current(),
        probes: probes(),
        sshInstances: sshInstances(),
        sshStatuses: sshStatuses(),
        sshStateText,
      }, {
        run,
        connectSsh: ssh.connect,
        switchTo: (host) => activate(host.id),
        openWindow: (host) => desktopOpenNewWindowForHost(host.id),
        setDefault: (id) => void setDefault(id).catch((failure) => toast.error(messageOf(failure))),
        edit: (host, instance) => instance ? selectSsh(instance.id) : edit(host, isRelayOnlyHost(host)),
        toggleSsh: (id, connected) => void (connected ? ssh.disconnect(id) : ssh.connect(id)).catch((failure) => toast.error(
          t(connected ? "settings.remoteInstances.sidebar.toast.disconnectFailed" : "settings.remoteInstances.sidebar.toast.connectFailed"),
          { description: messageOf(failure) },
        )),
        remove: async (host, instance) => {
          if (instance) await ssh.removeInstance(instance.id);
          await remove(host.id);
        },
      });
      return {
        hosts: hosts(),
        loading: loading() || sshLoading(),
        otherServerName: hosts().find((host) => host.id === current())?.label,
        controlsFor: (host) => ({ ...controls(host), openWindow: undefined }),
      };
    },
    rename: (host) => save({ id: host.id, label: host.label }, false),
    saveAddress: async (input, existing) => save(addressChange(input, existing), !existing),
    importLink,
  };

  return { actions, reload, remove, activate, confirmHeaders: headers.renderDialog };
}
