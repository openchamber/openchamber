import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { WorkStatusSubagentsSection } from "@/components/chat/work-status/WorkStatusSubagentsSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { SyncProvider } from "@/sync/sync-context";
import { getSyncChildStores } from "@/sync/sync-refs";

import {
  SUBAGENTS_DIRECTORY,
  subagentsChildrenOf,
  subagentsParentOf,
  workStatusSubagentsSectionStates,
} from "../../../src/ui/work-status-subagents-section.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://subagents.test", fetch: () => new Promise<Response>(() => undefined) });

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

function Seed() {
  useLayoutEffect(() => {
    const sessions = workStatusSubagentsSectionStates.flatMap((state) => [subagentsParentOf(state), ...subagentsChildrenOf(state)]);
    const children = workStatusSubagentsSectionStates.flatMap((state) => state.children);
    getSyncChildStores().getChild(SUBAGENTS_DIRECTORY)?.setState({
      session: sessions,
      session_status: Object.fromEntries(children.flatMap((child) => (child.status === "failed" ? [] : [[child.id, { type: child.status }]]))),
      sessionStatusReady: true,
    });
  }, []);
  return null;
}

export function WorkStatusSubagentsSectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ workStatusExpandedSections: {}, isMobile: false });
    useProjectsStore.setState({ projects: [] });
    const failed = workStatusSubagentsSectionStates.flatMap((state) => state.children).filter((child) => child.status === "failed");
    useGlobalSessionStatusStore.setState({
      statusById: new Map(),
      observedById: new Map(failed.map((child) => [child.id, { directory: SUBAGENTS_DIRECTORY, outcome: "failed" as const }])),
    });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <SyncProvider sdk={sdk} directory={SUBAGENTS_DIRECTORY}>
      <I18nProvider>
        <TooltipProvider>
          <Seed />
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
    </SyncProvider>
  );
}
