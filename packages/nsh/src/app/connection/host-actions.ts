import { effect, signal } from "nsh";
import { DesktopHosts, ServerSwitch } from "openchamber-native";

import { parsePairingConnectionPayload } from "@/lib/connectionPayload";
import { takePendingDesktopHostActions } from "@/lib/desktop";
import { LOCAL_HOST_ID } from "@/lib/desktopCurrentHost";
import { desktopHostsGet, desktopOpenNewWindowForHost, importDesktopHostPairing, redactSensitiveUrl } from "@/lib/desktopHosts";
import type { DesktopHost, DesktopHostRelay } from "@/lib/desktopHosts";

import { desktopBridge } from "../../desktop";
import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";
import { switchFailure } from "./switch-failure";

export const savedHostsVersion = signal(0);

const addressOf = (raw: string): string => {
  if (!URL.canParse(raw)) return raw;
  const url = new URL(raw);
  url.hash = "";
  return url.href.replace(/\/+$/, "");
};

export const leadsToSamePlace = (host: DesktopHost, url: string, relay: DesktopHostRelay | null): boolean => {
  const saved = host.relay;
  const sameRelay = !relay || (saved?.relayUrl === relay.relayUrl && saved.hostEncPubJwk.x === relay.hostEncPubJwk.x && saved.hostEncPubJwk.y === relay.hostEncPubJwk.y);
  return sameRelay && addressOf(host.apiUrl || host.url) === addressOf(url);
};

const labelOf = async (id: string): Promise<string> =>
  redactSensitiveUrl((await desktopHostsGet()).hosts.find((host) => host.id === id)?.label ?? id);

export async function activateHost(id: string): Promise<boolean> {
  const outcome = await ServerSwitch.switchTo(id);
  if (outcome.status === "switched" || outcome.status === "superseded") return true;
  toast.error(switchFailure(outcome, await labelOf(id)));
  return false;
}

export async function pairAndActivate(link: string): Promise<void> {
  const payload = parsePairingConnectionPayload(link);
  if (!payload) throw new Error("invalid-connect-link");
  const config = await desktopHostsGet();
  const imported = await importDesktopHostPairing(link, config.hosts);
  const paired = imported.hosts.find((host) => host.id === imported.hostId);
  if (!paired) throw new Error("pairing-redeem-failed");
  const before = config.hosts.find((host) => host.id === imported.hostId);
  const added = !before || leadsToSamePlace(before, paired.url, paired.relay ?? null) ? paired : {
    id: crypto.randomUUID(),
    label: payload.label || redactSensitiveUrl(paired.url),
    url: paired.url,
    apiUrl: paired.apiUrl,
    clientToken: paired.clientToken,
    relay: paired.relay,
    requestHeaders: payload.headers,
  };
  DesktopHosts.saveHost(JSON.stringify(added));
  await activateHost(added.id);
}

const failureText = (message: string) => {
  if (message === "invalid-connect-link") return t("settings.remoteInstances.direct.error.invalidConnectLink");
  if (message === "pairing-redeem-failed") return t("mobile.connect.error.unreachable");
  return t("onboarding.remoteConnection.errors.failedToSaveConnection");
};

export function followHostLinks(ownServerOpened: Promise<void>): void {
  const run = async () => {
    await ownServerOpened;
    for (const action of await takePendingDesktopHostActions()) {
      try {
        if (action.type === "pairing") await pairAndActivate(action.link);
        else await activateHost(action.hostId);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        console.warn("[desktop] host action failed", action.type);
        toast.error(failureText(message));
      }
    }
  };
  const start = () => void run();
  effect(() => {
    window.addEventListener("openchamber:host-actions-ready", start);
    start();
    return () => window.removeEventListener("openchamber:host-actions-ready", start);
  });
}

async function defaultHost(): Promise<string> {
  const { defaultHostId } = await desktopHostsGet().catch(() => ({ defaultHostId: null }));
  return defaultHostId && !DesktopHosts.remoteMachinesBlocked() ? defaultHostId : LOCAL_HOST_ID;
}

export async function openDefaultHost(): Promise<void> {
  const host = await defaultHost();
  if (host !== LOCAL_HOST_ID) await activateHost(host);
}

export async function connectAppWindow(host: string | undefined): Promise<boolean> {
  const wanted = host ?? await defaultHost();
  return await activateHost(wanted) || (wanted !== LOCAL_HOST_ID && await activateHost(LOCAL_HOST_ID));
}

export const opensHostWindows = (): boolean => desktopBridge()?.commands.has("desktop_new_window_for_host") ?? false;

export async function openHostInNewWindow(id: string): Promise<void> {
  const outcome = await ServerSwitch.reach(id);
  if (outcome.status !== "ready") {
    toast.error(switchFailure(outcome, await labelOf(id)));
    return;
  }
  await desktopOpenNewWindowForHost(id).catch((error) => {
    toast.error(t("desktopHostSwitcher.error.failedToOpenNewWindow"), { description: error instanceof Error ? error.message : String(error) });
  });
}
