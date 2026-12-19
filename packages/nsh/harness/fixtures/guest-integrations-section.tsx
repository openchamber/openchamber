import { host, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";

import { GuestIntegrationsSection } from "../../src/ui/guest-integrations-section";
import type { GuestOauthAccess } from "../../src/ui/guest-integrations-section";
import { GUEST_INTEGRATIONS_WIDTH, guestIntegrationDirections, guestIntegrationGuests, guestIntegrationStatuses } from "../../src/ui/guest-integrations-section.states";
import { probe } from "../probe";

export function GuestIntegrationsSectionFixture() {
  useGuestsStore.setState({ guests: guestIntegrationGuests, status: "ready" });
  const reloadCatalog = () => {
    const guests = guestIntegrationGuests.map((guest) => ({ ...guest, integration: guest.integration && { ...guest.integration } }));
    const arrived = { ...guests[0], id: "late-arrival", name: "Late Arrival" };
    useGuestsStore.setState({ guests: [arrived, ...guests], status: "ready" });
  };
  const connected = probe("guest-connect");
  const oauth: GuestOauthAccess = {
    status: (guestId) => guestIntegrationStatuses.get(guestId),
    setStatus: () => undefined,
    refresh: async (guestId) => guestIntegrationStatuses.get(guestId) ?? null,
    saveClient: async () => null,
    saveToken: async () => {
      connected();
      return null;
    },
    saveSettings: async () => null,
    start: async () => null,
    disconnect: async () => null,
    completed: () => false,
    pollMs: 1_500,
    watchMs: 180_000,
  };
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground antialiased">
      {host.params.refresh === "true" ? <View testID="refresh" style={{ width: 8, height: 8 }} onPress={reloadCatalog} /> : null}
      {guestIntegrationDirections.map((direction) => (
        <View testID={`guests-${direction}-frame`} style={{ width: GUEST_INTEGRATIONS_WIDTH, direction }}>
          <GuestIntegrationsSection testID={`guests-${direction}`} oauth={oauth} loadNotificationChannels={async () => []} />
        </View>
      ))}
    </View>
  );
}
