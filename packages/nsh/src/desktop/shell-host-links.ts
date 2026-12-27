import { AlertDialog } from "nsh/base";
import { DesktopHosts } from "openchamber-native";
import { z } from "zod";

import { deepLinkScheme } from "./links";
import type { MenuLocale } from "./menu-labels.generated";
import { pairingPrompt, parsePairingLink } from "./pairing-link";
import type { HostAction } from "./shell-types";

const LOCAL_HOST_ID = "local";
const hostsSchema = z.looseObject({ hosts: z.array(z.looseObject({ id: z.string() })).catch([]) });
const REMOTE_MACHINES_REFUSAL = "Your organization's policy turns off other machines on this computer. An administrator can allow them with \"remoteMachines\": true in the policy file.";

type ShellHostLinksHost = {
  menuLocale: () => MenuLocale;
  revealMainWindow: () => boolean;
  toPrimary: (event: string) => void;
};

export class ShellHostLinks {
  private readonly pending: HostAction[] = [];

  constructor(private readonly host: ShellHostLinksHost) {}

  take(): HostAction[] {
    const taken = this.pending.splice(0);
    return DesktopHosts.remoteMachinesBlocked() ? taken.filter((action) => action.type === "host" && action.hostId === LOCAL_HOST_ID) : taken;
  }

  async confirmPairing(raw: string): Promise<void> {
    const link = raw.trim().replace(`${deepLinkScheme()}:`, "openchamber:");
    const pairing = parsePairingLink(link);
    if (!pairing) {
      console.warn("[desktop] invalid connect link");
      return;
    }
    if (DesktopHosts.remoteMachinesBlocked()) {
      await AlertDialog.show({ title: "Other machines are turned off", description: REMOTE_MACHINES_REFUSAL, actions: [{ id: "ok", label: "OK" }] });
      return;
    }
    this.host.revealMainWindow();
    const prompt = pairingPrompt(this.host.menuLocale(), pairing);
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
    this.queue({ type: "pairing", link });
  }

  queueHostSwitch(hostId: string): void {
    if (!hostId) return;
    if (hostId !== LOCAL_HOST_ID) {
      if (DesktopHosts.remoteMachinesBlocked()) return;
      const saved = hostsSchema.safeParse(JSON.parse(DesktopHosts.get()));
      if (!saved.success || !saved.data.hosts.some((host) => host.id === hostId)) {
        console.warn("[desktop] host link to a machine that is not saved");
        return;
      }
    }
    this.host.revealMainWindow();
    this.queue({ type: "host", hostId });
  }

  private queue(action: HostAction): void {
    this.pending.push(action);
    if (this.pending.length > 8) this.pending.shift();
    this.host.toPrimary("openchamber:host-actions-ready");
  }
}
