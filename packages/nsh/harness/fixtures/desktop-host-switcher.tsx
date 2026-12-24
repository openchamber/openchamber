import { host, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { DesktopHostSwitcherDialog } from "../../src/ui/desktop-host-switcher";
import type { DesktopHostSwitcherModal, DesktopHostSwitcherRow } from "../../src/ui/desktop-host-switcher";
import {
  DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN,
  desktopHostSwitcherHosts,
  desktopHostSwitcherStates,
} from "../../src/ui/desktop-host-switcher.states";
import { probe } from "../probe";

const rows: DesktopHostSwitcherRow[] = [
  { id: "local", label: "Local", url: `${DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN}/`, local: true, ssh: false, active: true, isDefault: true, probeStatus: "ok", latencyMs: 1 },
  ...desktopHostSwitcherHosts.map((host) => ({
    id: host.id,
    label: host.label,
    url: `${host.url}/`,
    local: false,
    ssh: host.ssh === true,
    sshPhase: host.sshPhase,
    probeStatus: host.probe.status,
    latencyMs: host.probe.latencyMs,
    active: false,
    isDefault: false,
  })),
];

const BLOCKED = new Set(["unreachable", "wrong-service", "incompatible", "relay-limit"]);
const CLOSED: DesktopHostSwitcherModal = { open: false, kind: "ssh", hostId: null, hostLabel: "", phase: "idle", detail: null, error: null };

function Frame(props: { id: string; width: number; direction: "ltr" | "rtl" }) {
  const { id } = props;
  const switchingHostId = signal<string | null>(null);
  const modal = signal<DesktopHostSwitcherModal>(CLOSED);

  const switchTo = (hostId: string) => {
    probe(`${id}:switch:${hostId}`)();
    const host = rows.find((row) => row.id === hostId);
    if (!host || host.local || host.ssh || !host.probeStatus || !BLOCKED.has(host.probeStatus)) return;
    modal.set({
      open: true,
      kind: "check",
      hostId,
      hostLabel: host.label,
      phase: "idle",
      detail: null,
      error: t("desktopHostSwitcher.toast.instanceUnreachable", { host: host.label }),
    });
  };

  return (
    <View testID={`${id}-frame`} style={{ width: props.width, direction: props.direction }}>
      <DesktopHostSwitcherDialog
        testID={id}
        open
        embedded
        onOpenChange={probe(`${id}:onOpenChange`)}
        hosts={rows}
        currentLabel="Local"
        defaultLabel="Local"
        switchingHostId={switchingHostId()}
        switchModal={modal()}
        hasLocalOrigin
        onRefresh={probe(`${id}:refresh`)}
        onSwitch={switchTo}
        onConnectSsh={(hostId) => {
          probe(`${id}:connect:${hostId}`)();
          switchingHostId.set(hostId);
        }}
        onSetDefault={(hostId) => probe(`${id}:default:${hostId}`)()}
        onOpenInNewWindow={(hostId) => probe(`${id}:window:${hostId}`)()}
        onAddMachine={probe(`${id}:add`)}
        onRetrySwitch={() => {
          const hostId = modal().hostId;
          probe(`${id}:retry:${hostId ?? "none"}`)();
          if (hostId) switchTo(hostId);
        }}
        onSwitchToLocal={() => {
          probe(`${id}:switchToLocal`)();
          modal.set(CLOSED);
        }}
        onCancelSwitch={() => {
          probe(`${id}:cancelSwitch`)();
          switchingHostId.set(null);
          modal.set(CLOSED);
        }}
        onSwitchModalClose={() => {
          probe(`${id}:closeSwitch`)();
          modal.set(CLOSED);
        }}
      />
    </View>
  );
}

export function DesktopHostSwitcherDialogFixture() {
  const only = host.params.state;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {desktopHostSwitcherStates.filter((state) => !only || state.id === only).map((state) => (
        <Frame id={state.id} width={state.width} direction={state.direction} />
      ))}
    </View>
  );
}
