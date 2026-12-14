import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { TooltipProvider } from "@/components/ui/tooltip";
import { WorktreesView } from "@/components/views/WorktreesView";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";
import {
  otherWorktreesViewProject,
  worktreesViewFixtureStates,
  worktreesViewHeight,
  worktreesViewLocale,
  worktreesViewProject,
} from "../../../src/ui/worktrees-view.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "http://worktrees-view.test",
  fetch: () => new Promise<Response>(() => {}),
});

export function WorktreesViewFixture() {
  const [states] = useState(() => {
    const params = new URLSearchParams(location.search);
    return worktreesViewFixtureStates(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  });
  const locale = useI18nStore((state) => state.locale);
  const opened = useUIStore((state) => state.isNewWorktreeDialogOpen);
  const active = useProjectsStore((state) => state.activeProjectId);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const web = createWebAPIs();
    registerRuntimeAPIs({
      ...web,
      git: {
        ...web.git,
        checkIsGitRepository: async () => true,
        listGitWorktrees: async () => [],
        worktree: undefined,
      },
    });
    const previousProjects = useProjectsStore.getState();
    const previousUI = useUIStore.getState();
    useProjectsStore.setState({
      projects: [worktreesViewProject, otherWorktreesViewProject],
      activeProjectId: otherWorktreesViewProject.id,
      setActiveProjectIdOnly: (id) => useProjectsStore.setState({ activeProjectId: id }),
    });
    useUIStore.setState({ worktreesPageProjectId: states[0].projectId, isNewWorktreeDialogOpen: false });
    void useI18nStore.getState().setLocale(worktreesViewLocale);
    setReady(true);
    return () => {
      useUIStore.setState(previousUI);
      useProjectsStore.setState(previousProjects);
      registerRuntimeAPIs(null);
    };
  }, [states]);

  return (
    <I18nProvider>
      <TooltipProvider>
        <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
          {ready && locale === worktreesViewLocale ? (
            <SyncProvider sdk={sdk} directory={worktreesViewProject.path}>
              {states.map(({ id, width, direction, projectId }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} className="relative" style={{ width, height: worktreesViewHeight }}>
                  <WorktreesView />
                  {opened && active === projectId ? (
                    <span data-testid={`${id}-dialog-requested`} aria-hidden className="pointer-events-none absolute bottom-0 start-0 z-20 size-px" />
                  ) : null}
                </div>
              ))}
              <Tagger apply={(root) => {
                for (const { id } of states) {
                  const view = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                  if (view?.matches(".absolute.inset-0")) {
                    view.setAttribute("data-testid", id);
                    view.querySelector("button")?.setAttribute("data-testid", `${id}-new`);
                  }
                }
              }} />
            </SyncProvider>
          ) : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
