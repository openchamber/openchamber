import { Popover } from "@base-ui/react/popover";
import type { GuestStatusControl } from "@openchamber/sdk";
import { useState } from "react";

import { StatusHeaderControls } from "@/components/chat/work-status/StatusHeaderControls";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { TooltipProvider } from "@/components/ui/tooltip";

import { statusHeaderControlsStates } from "../../../src/ui/status-header-controls.states";
import { Tagger } from "./tag";

const requested = new URLSearchParams(location.search).get("case");
const state = statusHeaderControlsStates.find(({ id }) => id === requested) ?? statusHeaderControlsStates[0];

function tagParts(root: HTMLElement) {
  root.querySelector("[data-work-status-controls]")?.setAttribute("data-testid", state.id);
  for (const control of state.controls) {
    const id = `${state.id}-${control.id}`;
    const button = root.querySelector(`[data-work-status-control="${control.id}"] button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("span[dir]")?.setAttribute("data-testid", `${id}-label`);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-arrow`);
    if (control.kind !== "select" || button?.getAttribute("aria-expanded") !== "true") continue;
    const menu = root.querySelector("[data-work-status-popup]");
    menu?.setAttribute("data-testid", `${id}-menu`);
    menu?.querySelectorAll('[role="menuitemradio"]').forEach((item, index) => {
      const optionId = `${id}-option-${control.options[index].value}`;
      item.setAttribute("data-testid", optionId);
      item.querySelector("span[dir]")?.setAttribute("data-testid", `${optionId}-label`);
    });
  }
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${state.id}-tooltip`);
}

export function StatusHeaderControlsFixture() {
  const [controls, setControls] = useState<GuestStatusControl[]>(state.controls);
  const [calls, setCalls] = useState<[string, string?][]>([]);
  function activate(...args: [string, string?]) {
    setCalls(previous => [...previous, args]);
    const [id, value] = args;
    if (value !== undefined) {
      setControls(previous => previous.map(control => control.kind === "select" && control.id === id
        ? { ...control, value }
        : control));
    }
  }
  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <Popover.Root>
        <Popover.Portal keepMounted container={document.getElementById("fixture")}>
          <div data-calls={JSON.stringify(calls)} style={{ width: 360, height: 280, padding: "56px 24px" }}>
            <Tagger apply={tagParts} />
            <WorkStatusTouchContext.Provider value={state.touch}>
              <div className={state.layout === "inline" ? "flex items-center gap-1" : undefined}>
                <StatusHeaderControls controls={controls} layout={state.layout} onActivate={activate} />
              </div>
            </WorkStatusTouchContext.Provider>
          </div>
        </Popover.Portal>
      </Popover.Root>
    </TooltipProvider>
  );
}
