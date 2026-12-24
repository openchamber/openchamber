import { GuestIntegrationsSection } from "@/components/sections/integrations/GuestIntegrationsSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useGuestsStore } from "@/lib/guests/store";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { GUEST_INTEGRATIONS_WIDTH, guestIntegrationDirections, guestIntegrationGuests, guestIntegrationStatuses } from "../../../src/ui/guest-integrations-section.states";
import { Tagger } from "./tag";

useGuestsStore.setState({ guests: guestIntegrationGuests, status: "ready", runtimeKey: getRuntimeKey() });

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  const status = /\/api\/guests\/([^/]+)\/oauth\/status/.exec(target);
  if (status) {
    const found = guestIntegrationStatuses.get(decodeURIComponent(status[1] ?? ""));
    if (!found) return new Response(null, { status: 404 });
    return Response.json({ ...found.connection, hasClient: found.hasClient, settings: found.settings, secretsSet: found.secretsSet, redirectUri: found.redirectUri });
  }
  if (target.includes("/api/notifications/channels")) return Response.json({ channels: [] });
  if (target.endsWith("/api/guests")) return new Response(null, { status: 503 });
  return originalFetch(input, init);
};

function tagSections(root: HTMLElement) {
  for (const direction of guestIntegrationDirections) {
    const frame = root.querySelector(`[data-testid="guests-${direction}-frame"]`);
    frame?.firstElementChild?.setAttribute("data-testid", `guests-${direction}`);
  }
}

export function GuestIntegrationsSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagSections} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {guestIntegrationDirections.map((direction) => (
            <div key={direction} className="@container" dir={direction} data-testid={`guests-${direction}-frame`} style={{ width: GUEST_INTEGRATIONS_WIDTH }}>
              <GuestIntegrationsSection />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
