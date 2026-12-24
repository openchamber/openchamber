import * as React from "react";
import { OpenCode } from "@opencode/client";

import { WorkStatusContextSection } from "@/components/chat/work-status/WorkStatusContextSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { I18nProvider } from "@/lib/i18n";
import type { Session, UserMessage } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSyncRuntime } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import {
  WORK_STATUS_CONTEXT_DIRECTORY as directory,
  workStatusContextSectionStates,
} from "../../../src/ui/work-status-context-section.states";
import type { WorkStatusContextSectionState } from "../../../src/ui/work-status-context-section.states";
import { Tagger } from "./tag";

const noAnswerThatEmptiesSessions = () => new Promise<Response>(() => undefined);
const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  if (target.includes("/session-knowledge/summary")) {
    const sessionId = new URL(target, "http://fixture").searchParams.get("sessionId");
    const state = workStatusContextSectionStates.find((entry) => entry.sessionId === sessionId);
    return Response.json(state?.knowledge ?? { notes: [], plans: [], memory: { global: 0, project: 0 } });
  }
  if (target.includes("/config/skills")) return Response.json({ skills: [] });
  if (target.includes("/api/")) return noAnswerThatEmptiesSessions();
  return originalFetch(input, init);
};

const sdk = OpenCode.make({ baseUrl: "http://context-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });

const sessionOf = (state: WorkStatusContextSectionState): Session => ({
  id: state.sessionId, projectID: "project", directory, title: state.id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: { linked_issues: [...state.linked] } },
});

const messagesOf = (state: WorkStatusContextSectionState): UserMessage[] => (state.loadedSkills.length === 0 ? [] : [{
  id: `${state.sessionId}-message`, sessionID: state.sessionId, role: "user", time: { created: 1 },
  skills: state.loadedSkills.map((skill) => ({ id: skill.id, name: skill.name })),
}]);

function rowIds(state: WorkStatusContextSectionState): string[] {
  const memory = state.knowledge.memory.global + state.knowledge.memory.project;
  return [
    ...state.linked.map((_entry, index) => `linked-${index}`),
    ...state.knowledge.notes.map((_note, index) => `note-${index}`),
    ...state.knowledge.plans.map((_plan, index) => `pinned-plan-${index}`),
    ...state.loadedSkills.map((_skill, index) => `skill-${index}`),
    ...(memory > 0 ? ["memory"] : []),
    "skills",
    "mcp",
  ];
}

function tagRows(root: HTMLElement) {
  for (const state of workStatusContextSectionStates) {
    const section = root.querySelector(`[data-testid="${state.id}-frame"] [data-work-status-section]`);
    if (!section) continue;
    section.setAttribute("data-testid", state.id);
    const rows = Array.from(section.children).slice(1);
    rowIds(state).forEach((name, index) => {
      const row = rows[index];
      if (!row) return;
      const id = `${state.id}-${name}`;
      row.setAttribute("data-testid", id);
      const buttons = Array.from(row.querySelectorAll("button"));
      if (name.startsWith("linked-")) {
        buttons[1]?.setAttribute("data-testid", `${id}-copy`);
        buttons[2]?.setAttribute("data-testid", `${id}-unlink`);
      } else if (name.startsWith("note-") || name.startsWith("pinned-plan-")) {
        buttons[0]?.setAttribute("data-testid", `${id}-unpin`);
      }
    });
  }
}

function Publish() {
  const { childStores } = useSyncRuntime();
  React.useLayoutEffect(() => {
    const store = childStores.ensureChild(directory, { bootstrap: false });
    store.setState({
      session: workStatusContextSectionStates.map(sessionOf),
      message: Object.fromEntries(workStatusContextSectionStates.map((state) => [state.sessionId, messagesOf(state)])),
    });
  }, [childStores]);
  return null;
}

export function WorkStatusContextSectionFixture() {
  const [apis] = React.useState(createWebAPIs);
  React.useState(() => {
    useUIStore.setState({ workStatusExpandedSections: { "context-sources": true } });
    return null;
  });
  return (
    <RuntimeAPIProvider apis={apis}><I18nProvider>
      <TooltipProvider>
        <SyncProvider sdk={sdk} directory={directory}>
          <Publish />
          <Tagger apply={tagRows} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {workStatusContextSectionStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <WorkStatusContextSection sessionId={state.sessionId} directory={directory} />
              </div>
            ))}
          </div>
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider></RuntimeAPIProvider>
  );
}
