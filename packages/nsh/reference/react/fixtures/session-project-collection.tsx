import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { SessionProjectCollection } from "@/components/session/sidebar/list/SessionProjectCollection";
import type { SessionProjectListProps } from "@/components/session/sidebar/projects/SessionProjectScroller";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api";
import { collectionDirectory, collectionProject, collectionSession, projectCollectionActions, projectCollectionStates, projectCollectionTopology, projectCollectionView } from "../../../src/ui/session-project-collection.states";
import type { ProjectCollectionState } from "../../../src/ui/session-project-collection.states";

const sdk = OpenCode.make({ baseUrl: "https://collection-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const seed = (state: ProjectCollectionState) => {
  const sessions = state === "empty" || state === "default" || state === "loading" ? [] : [collectionSession];
  useGlobalSessionsStore.getState().applySnapshot(sessions, [], state === "loading" ? "loading" : "ready");
};

function Collection() {
  const [state, setState] = useState<ProjectCollectionState>("visible");
  const [fresh, setFresh] = useState(0);
  const select = (next: ProjectCollectionState) => {
    if (next === "hidden") setFresh((value) => value + 1);
    seed(next);
    setState(next);
  };
  const renderList = ({ model, view, actions }: SessionProjectListProps) => (
    <div data-testid="collection-render-list" className="flex flex-col gap-2 p-2">
      {view.hasSessionSearchQuery ? model.searchEmptyState : model.sectionsForRender.length ? model.sectionsForRender.map(({ project, groups }) => (
        <div key={project.id} className="flex flex-col items-start">
          <Button data-testid={`collection-project-${project.id}`} variant="ghost" size="sm" onClick={() => actions.toggleProject(project.id)}>{project.label}</Button>
          {groups.flatMap((group) => group.sessions.map(({ session }) => <span key={session.id} data-testid={`collection-session-${session.id}`}>{session.title}</span>))}
        </div>
      )) : model.emptyState}
    </div>
  );
  return (
    <div className="flex w-fit flex-col gap-2 bg-background p-4">
      <div className="flex flex-wrap gap-1">
        {projectCollectionStates.map((item) => <Button key={item} data-testid={`collection-state-${item}`} variant="ghost" size="xs" onClick={() => select(item)}>{item}</Button>)}
      </div>
      <div data-testid="collection-frame" dir={state === "rtl" ? "rtl" : "ltr"} style={{ width: state === "rtl" ? 210 : 340, height: 310 }}>
        <SessionProjectCollection key={fresh} topology={projectCollectionTopology(state)} actions={projectCollectionActions}
          view={{ ...projectCollectionView(state), emptyState: <span>No fixture sessions</span>, searchEmptyState: <span>No matching fixture sessions</span>,
            renderList: state === "default" ? undefined : renderList }} />
      </div>
    </div>
  );
}

export function SessionProjectCollectionFixture() {
  const [apis] = useState(createWebAPIs);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const sessions = useGlobalSessionsStore.getState();
    const projects = useProjectsStore.getState();
    const sessionUI = useSessionUIStore.getState();
    useProjectsStore.setState({ projects: [collectionProject], activeProjectId: collectionProject.id });
    useSessionUIStore.setState({ currentSessionId: collectionSession.id, currentSessionDirectory: collectionDirectory });
    seed("visible");
    setReady(true);
    return () => {
      useGlobalSessionsStore.setState(sessions, true);
      useProjectsStore.setState(projects, true);
      useSessionUIStore.setState(sessionUI, true);
    };
  }, []);
  return ready ? <RuntimeAPIContext.Provider value={apis}><I18nProvider><SyncProvider sdk={sdk} directory={collectionDirectory}>
    <Collection />
  </SyncProvider></I18nProvider></RuntimeAPIContext.Provider> : null;
}
