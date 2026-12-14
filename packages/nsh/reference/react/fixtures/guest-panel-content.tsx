import { useState } from "react";

import { GuestPanelContent } from "@/components/layout/GuestPanelContent";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { useI18nStore } from "@/lib/i18n/store";

import { GUEST_MISSING_MODE, GUEST_PANEL_MODE, guestPanelContentStates, guestPanelGuest } from "../../../src/ui/guest-panel-content.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function tagPanels(root: HTMLElement) {
  for (const state of guestPanelContentStates) {
    const container = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!container) continue;
    container.setAttribute("data-testid", state.id);
    if (!state.sharedSurface || !state.docking) continue;
    container.children[0]?.setAttribute("data-testid", `${state.id}-page`);
    container.children[1]?.setAttribute("data-testid", `${state.id}-surface`);
    container.children[1]?.firstElementChild?.setAttribute("data-testid", `${state.id}-pane`);
  }
}

function Fixture({ translated }: { translated: boolean }) {
  useState(() => {
    useGuestsStore.setState({ guests: [guestPanelGuest], status: "ready", runtimeKey: "fixture" });
    if (translated) useI18nStore.getState().setLocale("ar");
  });
  const states = translated ? guestPanelContentStates.filter((state) => state.direction === "rtl") : guestPanelContentStates;
  return (
    <LogoProviders>
      <TooltipProvider>
        <Tagger apply={tagPanels} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {states.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <GuestPanelContent mode={state.guestPresent ? GUEST_PANEL_MODE : GUEST_MISSING_MODE} sharedSurface={state.sharedSurface} docking={state.docking} surfaceMounted={state.surfaceMounted} panelOpen={state.panelOpen} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </LogoProviders>
  );
}

export function GuestPanelContentFixture() {
  return <Fixture translated={false} />;
}

export function GuestPanelContentTranslatedFixture() {
  return <Fixture translated />;
}
