import { useLayoutEffect, useState } from "react";

import { WorkStatusSubagentsSection } from "@/components/chat/work-status/WorkStatusSubagentsSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import {
  SUBAGENTS_DIRECTORY,
  subagentsChildrenOf,
  subagentsParentOf,
  workStatusSubagentsSectionStates,
} from "../../../src/ui/work-status-subagents-section.states";
import { SeededSync } from "./seeded-sync";
import { Tagger } from "./tag";

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of workStatusSubagentsSectionStates) {
    const section = fixture.querySelector(`[data-testid="${id}-frame"] [data-work-status-section]`);
    section?.setAttribute("data-testid", id);
    section?.querySelector('[aria-label="Open in the Subagents panel"]')?.setAttribute("data-testid", `${id}-open-panel`);
    const state = workStatusSubagentsSectionStates.find((candidate) => candidate.id === id);
    section?.querySelectorAll('button[aria-label^="Open "]').forEach((button) => {
      const label = button.getAttribute("aria-label") ?? "";
      const child = state?.children.find((candidate) => label === `Open ${candidate.title || "Subagent"}`);
      if (child) button.parentElement?.setAttribute("data-testid", `${id}-row-${child.id}`);
    });
  }
};

const children = workStatusSubagentsSectionStates.flatMap((state) => state.children);
const seeded = {
  session: workStatusSubagentsSectionStates.flatMap((state) => [subagentsParentOf(state), ...subagentsChildrenOf(state)]),
  session_status: Object.fromEntries(children.flatMap((child) => (child.status === "failed" ? [] : [[child.id, { type: child.status }]]))),
  sessionStatusReady: true,
};

export function WorkStatusSubagentsSectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ workStatusExpandedSections: {}, isMobile: false });
    useProjectsStore.setState({ projects: [] });
    const failed = children.filter((child) => child.status === "failed");
    useGlobalSessionStatusStore.setState({
      statusById: new Map(),
      observedById: new Map(failed.map((child) => [child.id, { directory: SUBAGENTS_DIRECTORY, outcome: "failed" as const }])),
    });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <SeededSync name="work-status-subagents-section" directory={SUBAGENTS_DIRECTORY} state={seeded}>
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={tagAll} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {workStatusSubagentsSectionStates.map(({ id, width, direction, parentId }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <WorkStatusSubagentsSection sessionId={parentId} directory={SUBAGENTS_DIRECTORY} />
              </div>
            ))}
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SeededSync>
  );
}
