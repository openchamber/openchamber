import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ProjectNotesTodoPanel } from "@/components/session/project-context/ProjectNotesTodoPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { createProjectIdFromPath } from "@/lib/projectId";
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from "@/stores/useProjectContextStore";
import { useAgentMemoryStore } from "@/stores/useAgentMemoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { knowledgeMemory, knowledgeProject, knowledgeState, nextNote } from "../../../src/ui/project-notes-todo-panel.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const state = knowledgeState(new URLSearchParams(location.search).get("state") ?? "");
const projectId = createProjectIdFromPath(knowledgeProject.path);
const sdk = OpenCode.make({ baseUrl: "https://knowledge-fixture.test", fetch: () => new Promise<Response>(() => undefined) });
const api = createWebAPIs();

export function ProjectNotesTodoPanelFixture() {
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(state.visible);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const ui = useUIStore.getState();
    const memory = useAgentMemoryStore.getState();
    const { entries } = useProjectContextStore.getState();
    useUIStore.setState({ projectContextTab: state.tab, isMobile: state.mobile, agentMemoryFeatureAvailable: state.memory, agentMemoryToolEnabled: state.memory,
      projectKnowledgePlanRequest: state.requestedPlan ? { projectContextId: projectId, planId: state.requestedPlan } : null });
    useAgentMemoryStore.setState({ disabled: state.memoryDisabled, projectPath: knowledgeProject.path, project: state.memory ? [knowledgeMemory] : [] });
    useProjectContextStore.setState({ entries: { ...entries, [projectId]: state.data } });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname.startsWith(`/api/project-context/${projectId}`)) {
        if (state.data.loading) return new Promise<Response>(() => undefined);
        if (state.data.error) return Promise.resolve(Response.json({ error: state.data.error }, { status: 503 }));
        if (url.pathname.endsWith("/plans/plan-1")) {
          return Promise.resolve(Response.json({ ...state.data.plans[0], body: "# Release plan\n\nReview the changes.", raw: "# Release plan\n\nReview the changes." }));
        }
        return Promise.resolve(Response.json(useProjectContextStore.getState().entries[projectId] ?? state.data));
      }
      if (url.pathname.startsWith("/api/agent-memory")) return new Promise<Response>(() => undefined);
      return original(input, init);
    };
    setReady(true);
    return () => {
      globalThis.fetch = original;
      useUIStore.setState(ui);
      useAgentMemoryStore.setState(memory);
      useProjectContextStore.setState({ entries });
    };
  }, []);
  const peerUpdate = () => useProjectContextStore.setState(({ entries }) => {
    const before = entries[projectId] ?? EMPTY_PROJECT_CONTEXT_ENTRY;
    const notes = [...before.notes.map((note) => note.id === "peer" ? { ...note, body: "Peer edit", updatedAt: 3 } : note), nextNote];
    const todos = before.todos.map((todo) => todo.id === "todo-open" ? { ...todo, completed: true } : todo);
    return { entries: { ...entries, [projectId]: { ...before, notes, todos } } };
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory="">
            <div dir={state.rtl ? "rtl" : "ltr"} style={{ padding: 16 }}>
              <div style={{ width: state.width, height: 520 }}>
                <Tag id={state.id}>{ready ? <ProjectNotesTodoPanel projectRef={state.project} visible={visible} /> : null}</Tag>
              </div>
              <button type="button" data-testid={`${state.id}-visibility`} onClick={() => setVisible((value) => !value)}>Toggle panel visibility</button>
              <button type="button" data-testid={`${state.id}-peer`} onClick={peerUpdate}>Apply peer update</button>
              <Tagger apply={(root) => {
                const scope = root.querySelector(`[data-testid="${state.id}"]`);
                const labels = useI18nStore.getState().dictionary;
                const nav = scope?.querySelector("nav");
                const search = nav?.parentElement?.querySelector(":scope > button");
                search?.setAttribute("data-testid", `${state.id}-search`);
                const input = scope?.querySelector('[role="search"] input');
                input?.setAttribute("data-testid", `${state.id}-search-input`);
                const tabs = { notes: labels["rightSidebar.contextNotesTodo.tabs.notes"], todos: labels["rightSidebar.contextNotesTodo.tabs.todos"], plans: labels["rightSidebar.contextNotesTodo.tabs.plans"], memory: labels["rightSidebar.contextNotesTodo.tabs.memory"] };
                for (const [id, label] of Object.entries(tabs)) [...nav?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim().startsWith(label))?.setAttribute("data-testid", `${state.id}-tab-${id}`);
              }} />
              <PortalsInFixture />
            </div>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
