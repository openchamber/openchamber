import * as React from "react";

import { SatelliteProjects } from "@/components/sections/machines/SatelliteProjects";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { beginSatelliteRemoval, satelliteProjectsStates } from "../../../src/ui/satellite-projects.states";
import type { SatelliteProjectsFixtureState } from "../../../src/ui/satellite-projects.states";

function tagRows(root: HTMLElement) {
  for (const state of satelliteProjectsStates) {
    const list = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!list) continue;
    list.setAttribute("data-testid", state.id);
    const projects = [...new Map(state.machine.satellite.map((project) => [project.identity, project])).values()];
    Array.from(list.children).slice(1).forEach((row, index) => {
      const project = projects[index];
      if (!project) return;
      const rowID = `${state.id}-${project.identity}`;
      row.setAttribute("data-testid", rowID);
      const body = row.firstElementChild;
      body?.querySelector(".rounded")?.setAttribute("data-testid", `${rowID}-state`);
      row.lastElementChild?.setAttribute("data-testid", `${rowID}-stop`);
      for (const line of Array.from(body?.children ?? []).slice(1)) {
        const text = line.textContent ?? "";
        if (line.tagName === "DIV") {
          line.setAttribute("data-testid", `${rowID}-sign-in`);
          line.querySelector("button")?.setAttribute("data-testid", `${rowID}-open-tab`);
        } else if (project.files.length > 0 && text === project.files.join(", ")) {
          line.setAttribute("data-testid", `${rowID}-files`);
        } else if (project.error && text === project.error) {
          line.setAttribute("data-testid", `${rowID}-error`);
        } else {
          const refused = project.refusedFiles?.find(({ path }) => text.startsWith(`${path}: `));
          if (refused) line.setAttribute("data-testid", `${rowID}-refused-${refused.path}`);
        }
      }
    });
  }
}

function RowTagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagRows(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function SatelliteProjectFrame({ state }: { state: SatelliteProjectsFixtureState }) {
  const [machine, setMachine] = React.useState(state.machine);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <SatelliteProjects machine={machine} onChange={(id, change) => setMachine((previous) =>
        id === previous.id ? change(previous) ?? previous : previous
      )} />
    </div>
  );
}

export function SatelliteProjectsFixture() {
  React.useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      const state = satelliteProjectsStates.find(({ machine }) =>
        url.pathname === `/api/openchamber/nodes/${encodeURIComponent(machine.id)}/satellite`);
      const identity = url.searchParams.get("identity");
      if (init?.method === "DELETE" && state && identity) {
        if (state.failUnbind) return Promise.resolve(Response.json({ error: "offline" }, { status: 503 }));
        return Promise.resolve(Response.json({ satellite: beginSatelliteRemoval(state.machine, identity) }));
      }
      return original(request, init);
    };
    return () => { window.fetch = original; };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RowTagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {satelliteProjectsStates.map((state) => <SatelliteProjectFrame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
