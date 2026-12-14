import { useLayoutEffect, useRef, useState } from "react";

import { ConnectedDevicesList } from "@/components/sections/remote-instances/ConnectedDevicesList";
import type { RemoteClientRecord } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { connectedDevicesListStates, type ConnectedDevicesListState } from "../../../src/ui/connected-devices-list.states";

function DeviceListFrame({ state }: { state: ConnectedDevicesListState }) {
  const { id, width, direction, props } = state;
  const [clients, setClients] = useState(props.clients);
  const [pending, setPending] = useState(props.pending);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = frame.current?.firstElementChild;
    list?.setAttribute("data-testid", id);
    let pendingIndex = 0;
    for (const row of list?.querySelectorAll("li") ?? []) {
      const button = row.querySelector("button");
      const description = button?.getAttribute("aria-describedby");
      const entryId = description
        ? clients.find((client) => description.endsWith(`-${client.id}`))?.id
        : pending[pendingIndex++]?.id;
      if (entryId === undefined) continue;
      const rowId = `${id}-${description ? "client" : "pending"}-${entryId}`;
      row.setAttribute("data-testid", rowId);
      const [name, meta] = row.querySelectorAll(":scope > span > span");
      name?.setAttribute("data-testid", `${rowId}-name`);
      meta?.setAttribute("data-testid", `${rowId}-meta`);
      button?.setAttribute("data-testid", `${rowId}-${description ? "revoke" : "cancel"}`);
    }
  }, [id, clients, pending]);

  const onRevoke = (client: RemoteClientRecord) => setClients((items) => items.map((item) => item.id === client.id
    || item.issuedBy === client.id ? { ...item, revokedAt: "2024-02-17T00:00:00Z" } : item));
  const onCancelPending = (entryId: string) => setPending((items) => items.filter((entry) => entry.id !== entryId));

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <ConnectedDevicesList clients={clients} pending={pending} loading={props.loading} onRevoke={onRevoke} onCancelPending={onCancelPending} />
    </div>
  );
}

export function ConnectedDevicesListFixture() {
  useLayoutEffect(() => {
    useUIStore.setState({ timeFormatPreference: "24h" });
  }, []);
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {connectedDevicesListStates.map((state) => <DeviceListFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
