import { useState } from "react";

import { TitlebarLeftControls } from "@/components/layout/TitlebarLeftControls";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { titlebarLeftControlsStates } from "../../../src/ui/titlebar-left-controls.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const states = titlebarLeftControlsStates.filter((state) => !state.behaviorOnly);

function tag(root: HTMLElement) {
  for (const state of states) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const controls = frame?.querySelector("[data-titlebar-left-controls]");
    if (!controls) continue;
    controls.setAttribute("data-testid", state.id);
    controls.firstElementChild?.setAttribute("data-testid", `${state.id}-cluster`);
    controls.querySelector("[data-sidebar-toggle]")?.setAttribute("data-testid", `${state.id}-sidebar`);
    const buttons = [...controls.querySelectorAll("button")];
    buttons.find((button) => !button.hasAttribute("data-sidebar-toggle"))?.setAttribute("data-testid", `${state.id}-new-session`);
  }
}

export function TitlebarLeftControlsFixture() {
  useState(() => {
    useUIStore.setState({ isSidebarOpen: false, sessionTabsEnabled: false });
    return true;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {states.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 48, position: "relative", transform: "translateZ(0)" }}>
              <TitlebarLeftControls />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
