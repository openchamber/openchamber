import * as React from "react";

import { TrackerSettings } from "@/components/sections/integrations/TrackerSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider } from "@/lib/i18n";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";

import { quietTrackerAPI } from "../../../src/ui/tracker-settings.fixture-api";
import { trackerSettingsStates } from "../../../src/ui/tracker-settings.states";
import { Tagger } from "./tag";

function tagCards(root: HTMLElement) {
  for (const state of trackerSettingsStates) {
    const card = root.querySelector(`[data-testid="${state.id}-frame"] button[aria-expanded]`)?.parentElement;
    card?.setAttribute("data-testid", state.id);
    card?.querySelector("button")?.setAttribute("data-testid", `${state.id}-trigger`);
    card?.querySelector('[data-settings-item$=".add-workspace"]')?.setAttribute("data-testid", `${state.id}-add-account`);
  }
}

export function TrackerSettingsFixture() {
  React.useState(() => {
    registerRuntimeAPIs(null);
    Object.assign(window, { __OPENCHAMBER_RUNTIME_APIS__: { trackers: quietTrackerAPI(() => undefined) } });
    useTrackerAuthStore.setState({
      entries: Object.fromEntries(trackerSettingsStates.map((state) => [
        state.descriptor.id,
        { status: state.status, isLoading: state.status === null, hasChecked: state.status !== null },
      ])),
    });
    return null;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagCards} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {trackerSettingsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="@container" style={{ width: state.width }}>
              <TrackerSettings descriptor={state.descriptor} extension={state.extension} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
