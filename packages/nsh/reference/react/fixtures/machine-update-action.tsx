import { useLayoutEffect, useState } from "react";

import { MachineUpdateAction, MachineUpdateCall, MachineUpdateConfirmDialog, MachineUpdateStatus } from "@/components/sections/machines/MachineUpdateAction";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { PauseClock } from "@/components/ui/pause-clock";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useMachineUpdateConfirm, useMachineUpdateStore } from "@/lib/locations/machine-update";

import {
  confirmID, localeID, machineUpdateConfirmStates, machineUpdateControlStates, machineUpdateStatusStates,
} from "../../../src/ui/machine-update-action.states";
import type { MachineUpdateFixtureState } from "../../../src/ui/machine-update-action.states";

const states = [...machineUpdateStatusStates, ...machineUpdateControlStates];

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagFixture(root: HTMLElement) {
  for (const { id, part } of states) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    if (part === "status") {
      tag(frame?.querySelector('[role="status"]'), id);
      continue;
    }
    const button = frame?.querySelector("button");
    const buttonID = part === "call" ? `${id}-action` : id;
    tag(button, buttonID);
    tag(frame?.querySelector('[role="status"]'), `${id}-status`);
    const describedBy = button?.getAttribute("aria-describedby");
    if (!describedBy) continue;
    const tooltip = document.getElementById(describedBy);
    if (!tooltip) continue;
    const popup = tooltip.closest('[data-slot="tooltip-content"]') ?? tooltip.querySelector('[data-slot="tooltip-content"]');
    tag(popup, `${buttonID}-tooltip`);
    if (popup && !root.contains(popup)) {
      const portal = Array.from(document.body.children).find((child) => child.contains(popup));
      if (portal) root.append(portal);
    }
  }
  const dialog = root.querySelector('[data-slot="dialog-content"]');
  tag(dialog, confirmID);
  const actions = dialog?.querySelectorAll('[data-slot="dialog-footer"] button');
  tag(actions?.[0], `${confirmID}-cancel`);
  tag(actions?.[1], `${confirmID}-accept`);
}

function Frame({ state, ready }: { state: MachineUpdateFixtureState; ready: boolean }) {
  const { direction } = useI18n();
  const { id, machine, part, width } = state;
  const run = useMachineUpdateStore((store) => store.runs[machine.id]?.phase);
  return (
    <div data-testid={ready ? `${id}-frame` : undefined} dir={direction === "rtl" ? direction : state.direction} style={{ width }}>
      {part === "status" ? <MachineUpdateStatus machine={machine} progressOnly={state.progressOnly} /> : part === "call" ? (
        <div className="flex w-full flex-wrap items-center justify-center">
          <MachineUpdateCall machineId={state.machineId ?? ""} />
        </div>
      ) : (
        <div className="flex flex-col items-start">
          <MachineUpdateAction machine={machine} variant={part} />
          {run === "queued" ? <MachineUpdateStatus machine={machine} progressOnly /> : null}
        </div>
      )}
    </div>
  );
}

function Frames({ root }: { root: HTMLElement }) {
  const { t, direction, setLocale } = useI18n();
  const [paused, setPaused] = useState(false);
  useLayoutEffect(() => {
    const freeze = () => {
      const dots = root.querySelector("[data-busy-dots]");
      if (!dots || dots.querySelector(".invisible")) return;
      observer.disconnect();
      setPaused(true);
    };
    const observer = new MutationObserver(freeze);
    observer.observe(root, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    freeze();
    return () => observer.disconnect();
  }, [root]);
  useLayoutEffect(() => {
    if (!paused) return;
    const observer = new MutationObserver(() => tagFixture(root));
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    tagFixture(root);
    return () => observer.disconnect();
  }, [paused, root]);
  return (
    <TooltipProvider delayDuration={300}>
      <OverlayContainerContext.Provider value={root}>
        <PauseClock paused={paused}>
          <div className="flex items-start gap-6 p-4">
            <div className="flex w-80 flex-col items-start gap-2">
              {machineUpdateStatusStates.map((state) => <Frame key={state.id} state={state} ready={paused} />)}
            </div>
            <div className="flex w-80 flex-col items-start gap-2">
              {machineUpdateControlStates.map((state) => <Frame key={state.id} state={state} ready={paused} />)}
              <Button
                data-testid={paused ? direction === "rtl" ? `${localeID}-applied` : localeID : undefined}
                size="sm"
                variant="outline"
                onClick={() => void setLocale(direction === "rtl" ? "en" : "ar")}
              >
                {t(direction === "rtl" ? "common.language.english" : "common.language.arabic")}
              </Button>
            </div>
          </div>
          <MachineUpdateConfirmDialog />
        </PauseClock>
      </OverlayContainerContext.Provider>
    </TooltipProvider>
  );
}

export function MachineUpdateStatusFixture() {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const previous = useMachineUpdateStore.getState();
    const checks = Object.fromEntries(states.flatMap(({ machine, updateState }) =>
      updateState.check ? [[machine.id, { result: updateState.check, at: Date.now() }]] : []));
    const runs = Object.fromEntries(states.flatMap(({ machine, updateState }) =>
      updateState.run ? [[machine.id, updateState.run]] : []));
    useMachineUpdateStore.setState({ checks, runs });
    const initial = machineUpdateConfirmStates.find(({ id }) => id === new URLSearchParams(location.search).get("state") || `#${id}` === location.hash);
    if (initial?.busy) useMachineUpdateConfirm.setState({ pending: { name: "Studio", busy: initial.busy, start: () => {} } });
    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/openchamber/nodes") return Promise.resolve(Response.json({ nodes: machineUpdateControlStates.filter(({ part }) => part === "call").map(({ machine }) => machine) }));
      if (path === "/api/openchamber/node/update-check") return Promise.resolve(Response.json({ available: false, currentVersion: "2.8.0" }));
      if (path === "/api/openchamber/node/update-install") return Promise.resolve(Response.json({ success: true, autoRestart: false }));
      return originalFetch(input, init);
    };
    setRoot(fixture);
    return () => {
      window.fetch = originalFetch;
      useMachineUpdateStore.setState(previous);
      useMachineUpdateConfirm.setState({ pending: null });
    };
  }, []);

  return root ? <I18nProvider><Frames root={root} /></I18nProvider> : null;
}
