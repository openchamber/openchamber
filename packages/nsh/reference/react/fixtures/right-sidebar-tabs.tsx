import { useLayoutEffect, useState } from "react";

import { ProjectContextPanel } from "@/components/layout/RightSidebarTabs";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ensureChatsRootDirectory } from "@/lib/chatDirectories";
import { useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useViewedNodePlan } from "@/lib/viewedNodePlan";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { createWebAPIs } from "../../../../web/src/api/index";

import { chats, project, rightSidebarTabsStates, sessionId, type SidebarState } from "../../../src/ui/right-sidebar-tabs.states";
import { LogoProviders } from "./openchamber-logo";

function Fixture({ state }: { state: SidebarState }) {
  const [ready, setReady] = useState(false);
  const [api] = useState(() => createWebAPIs());
  const choose = (id: string) => useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: state.directory });
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const git = useGitStore.getState();
    const session = useSessionUIStore.getState();
    const previousPlan = useViewedNodePlan.getState().plan;
    const language = useI18nStore.getState();
    const fetchOriginal = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/fs/home") return Promise.resolve(Response.json({ home: "/test-home", chatsRoot: chats.path }));
      if (url.pathname.startsWith("/api/project-context/")) return Promise.resolve(Response.json({ notes: [], todos: [], plans: [] }));
      return url.pathname.startsWith("/api/") ? Promise.resolve(Response.json({}, { status: 404 })) : fetchOriginal(input, init);
    };
    useProjectsStore.setState({ projects: [{ ...project, label: "Workspace App" }], activeProjectId: project.id });
    useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: state.directory, newSessionDraft: { ...session.newSessionDraft, open: false } });
    useViewedNodePlan.setState({ plan: state.plan });
    useGitStore.getState().setActiveDirectory(project.path);
    const gitEntry = useGitStore.getState().directories.get(project.path);
    if (gitEntry) useGitStore.setState({ directories: new Map(useGitStore.getState().directories).set(project.path, { ...gitEntry, isGitRepo: true }) });
    if (state.variant === "rtl") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    let current = true;
    if (state.variant === "chats") void ensureChatsRootDirectory().then(() => { if (current) setReady(true); });
    else setReady(true);
    return () => {
      current = false;
      window.fetch = fetchOriginal;
      useProjectsStore.setState(projects);
      useGitStore.setState(git);
      useViewedNodePlan.setState({ plan: previousPlan });
      useSessionUIStore.setState(session);
      if (state.variant === "rtl") useI18nStore.setState(language);
    };
  }, [state]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <div data-testid="fixture" className="w-fit bg-background p-4">
          {state.variant === "plan" ? (
            <div className="flex gap-2">
              <button type="button" data-testid={`${state.id}-leave`} onClick={() => choose("ses_other")}>Switch session</button>
              <button type="button" data-testid={`${state.id}-return`} onClick={() => choose(sessionId)}>Return to plan</button>
            </div>
          ) : null}
          <div data-testid={`${state.id}-frame`} style={{ width: state.width, height: 540 }} dir={state.variant === "rtl" ? "rtl" : "ltr"}>
            <div data-testid={state.id} className="h-full min-h-0">
              {ready ? <ProjectContextPanel visible={state.visible} onOpenPlan={() => {}} onActionComplete={() => {}} /> : null}
            </div>
          </div>
        </div>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}

export function ProjectContextPanelFixture() {
  return <Fixture state={rightSidebarTabsStates[0]} />;
}

export const rightSidebarTabsFixtures = rightSidebarTabsStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
