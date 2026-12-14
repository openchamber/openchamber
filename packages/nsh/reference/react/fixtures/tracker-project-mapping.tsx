import { TrackerProjectMapping } from "@/components/sections/integrations/TrackerProjectMapping";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { TrackerMappingResult } from "@/lib/trackers/types";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { trackerMappingProjects, trackerProjectMappingStates } from "../../../src/ui/tracker-project-mapping.states";
import type { TrackerProjectMappingState } from "../../../src/ui/tracker-project-mapping.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noProjects = new URLSearchParams(location.search).get("projects") === "none";
useProjectsStore.setState({
  projects: noProjects ? [] : trackerMappingProjects.map((project) => ({ id: project.id, path: project.path, label: project.label ?? undefined })),
});

const fixtureTrackers = (state: TrackerProjectMappingState) => {
  let current = state.result;
  return {
    mappingGet: async () => {
      if (current === "fail") throw new Error("offline");
      return current;
    },
    mappingSet: async (_provider: string, mapping: { defaultProjectPath: string | null; containerProjectPaths: Record<string, string> }) => {
      if (current === "fail" || !current.connected) return { connected: false };
      const next: TrackerMappingResult = {
        connected: true,
        defaultProjectPath: mapping.defaultProjectPath,
        containers: current.containers.map((entry) => ({ ...entry, projectPath: mapping.containerProjectPaths[entry.id] ?? null })),
      };
      current = next;
      return next;
    },
  };
};

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of trackerProjectMappingStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${state.id}-frame"]`);
    const content = frame?.firstElementChild;
    if (!frame || !content) continue;
    if (content.tagName === "P") {
      tag(content, `${state.id}-load-failed`);
      continue;
    }
    tag(content, state.id);
    const triggers = content.querySelectorAll('[data-slot="select-trigger"]');
    tag(triggers[0], `${state.id}-default`);
    const result = state.result;
    if (result !== "fail" && result.connected) {
      const shown = result.containers.filter((entry) => (entry.kind ?? "project") === "project");
      shown.forEach((entry, index) => tag(triggers[index + 1], `${state.id}-container-${entry.id}`));
    }
    const notes = [...content.querySelectorAll("p.text-xs")];
    if (noProjects) tag(notes[0], `${state.id}-empty-projects`);
    if (result !== "fail" && result.connected && result.containers.length === 0) tag(notes[notes.length - 1], `${state.id}-empty-containers`);
  }
};

export function TrackerProjectMappingFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {trackerProjectMappingStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <TrackerProjectMapping trackers={fixtureTrackers(state)} providerId={state.providerId} provider={state.provider} accountId="account-1" />
            </div>
          ))}
          <Tagger apply={tagAll} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
