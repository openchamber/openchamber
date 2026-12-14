import { host, platform, signal, View } from "nsh";

import type { RemoteClientRecord } from "@/lib/api/types";
import { useUIStore } from "@/stores/useUIStore";

import { ConnectedDevicesList } from "../../src/ui/connected-devices-list";
import { connectedDevicesListStates, type ConnectedDevicesListState } from "../../src/ui/connected-devices-list.states";
import { probe } from "../probe";

function DeviceListFrame({ state }: { state: ConnectedDevicesListState }) {
  const { id, width, direction, props } = state;
  const clients = signal(props.clients);
  const pending = signal(props.pending);
  const onRevoke = (client: RemoteClientRecord) => {
    probe(`${id}:revoke:${client.id}`)();
    clients.update((items) => items.map((item) => item.id === client.id
      || item.issuedBy === client.id ? { ...item, revokedAt: "2024-02-17T00:00:00Z" } : item));
  };
  const onCancelPending = (entryId: string) => {
    probe(`${id}:cancel:${entryId}`)();
    pending.update((items) => items.filter((entry) => entry.id !== entryId));
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ConnectedDevicesList testID={id} clients={clients()} pending={pending()} loading={props.loading} onRevoke={onRevoke} onCancelPending={onCancelPending} />
    </View>
  );
}

export function ConnectedDevicesListFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState({ timeFormatPreference: "24h" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {connectedDevicesListStates.map((state) => <DeviceListFrame state={state} />)}
    </View>
  );
}
