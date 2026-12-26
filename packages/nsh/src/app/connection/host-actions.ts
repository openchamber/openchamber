import { effect } from "nsh";
import { DesktopHosts, ServerSwitch } from "openchamber-native";

import { parsePairingConnectionPayload } from "@/lib/connectionPayload";
import { takePendingDesktopHostActions } from "@/lib/desktop";
import { LOCAL_HOST_ID } from "@/lib/desktopCurrentHost";
import { desktopHostsGet, importDesktopHostPairing, redactSensitiveUrl } from "@/lib/desktopHosts";
import type { DesktopHost, DesktopHostRelay } from "@/lib/desktopHosts";

import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";
import { switchFailure } from "./switch-failure";

const originOf = (url: string) => URL.canParse(url) ? new URL(url).origin : url;

export const leadsToSamePlace = (host: DesktopHost, url: string, relay: DesktopHostRelay | null): boolean => {
  const saved = host.relay;
  const sameRelay = !relay || (saved?.relayUrl === relay.relayUrl && saved.hostEncPubJwk.x === relay.hostEncPubJwk.x && saved.hostEncPubJwk.y === relay.hostEncPubJwk.y);
  return sameRelay && originOf(host.apiUrl || host.url) === originOf(url);
};

export async function activateHost(id: string): Promise<boolean> {
  const outcome = await ServerSwitch.switchTo(id);
  if (outcome.status === "switched" || outcome.status === "superseded") return true;
  const label = (await desktopHostsGet()).hosts.find((host) => host.id === id)?.label ?? id;
  toast.error(switchFailure(outcome, redactSensitiveUrl(label)));
  return false;
}

export async function pairAndActivate(link: string): Promise<void> {
  const config = await desktopHostsGet();
  const imported = await importDesktopHostPairing(link, config.hosts);
  const paired = imported.hosts.find((host) => host.id === imported.hostId);
  if (!paired) throw new Error("pairing-redeem-failed");
  const before = config.hosts.find((host) => host.id === imported.hostId);
  const keepsHeaders = parsePairingConnectionPayload(link)?.headers || !before || leadsToSamePlace(before, paired.url, paired.relay ?? null);
  DesktopHosts.saveHost(JSON.stringify(keepsHeaders ? paired : { ...paired, requestHeaders: undefined }));
  await activateHost(imported.hostId);
}

const failureText = (message: string) => {
  if (message === "invalid-connect-link") return t("settings.remoteInstances.direct.error.invalidConnectLink");
  if (message === "pairing-redeem-failed") return t("mobile.connect.error.unreachable");
  return t("onboarding.remoteConnection.errors.failedToSaveConnection");
};

export function followHostLinks(): void {
  const run = async () => {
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

export async function openDefaultHost(): Promise<void> {
  const { defaultHostId } = await desktopHostsGet().catch(() => ({ defaultHostId: null }));
  if (!defaultHostId || defaultHostId === LOCAL_HOST_ID || DesktopHosts.remoteMachinesBlocked()) return;
  await activateHost(defaultHostId);
}
