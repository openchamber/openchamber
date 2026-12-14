import { useLayoutEffect, useState } from "react";

import { ProjectsPage } from "@/components/sections/projects/ProjectsPage";
import { useProjectSettingsTabStore } from "@/components/sections/projects/projectSettingsTabs";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { projectPathFromId } from "@/lib/projectId";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { fixtureProjects, projectsPageStates, setupFor, setupWith, type PageState } from "../../../src/ui/projects-page.states";
import { LogoProviders } from "./openchamber-logo";

function installConfig(state: PageState) {
  const original = window.fetch;
  const byPath = new Map(fixtureProjects.map(({ path }) => [path, setupFor(path)]));
  let firstWrite: (() => void) | undefined;
  let writes = 0;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const match = /^\/api\/projects\/([^/]+)\/config$/.exec(url.pathname);
    if (!match) return url.pathname.startsWith("/api/") ? Response.json({}, { status: 404 }) : original(input, init);
    const path = projectPathFromId(decodeURIComponent(match[1]));
    if ((input instanceof Request ? input.method : init?.method) === "PUT") {
      const body = input instanceof Request ? input.clone() : new Response(init?.body);
      const { setupWorktree }: { setupWorktree?: string[] } = await body.json();
      if (setupWorktree) {
        writes += 1;
        if (writes === 1 && state.variant === "worktrees") await new Promise<void>((resolve) => { firstWrite = resolve; });
        byPath.set(path, setupWorktree);
      }
    }
    return Response.json(setupWith(byPath.get(path) ?? []));
  };
  return {
    finish: () => firstWrite?.(),
    restore: () => {
      firstWrite?.();
      window.fetch = original;
    },
  };
}

function tag(id: string) {
  const target = document.querySelector(`[data-testid="${id}"]`);
  target?.querySelector('[data-settings-item="projects.close"]')?.setAttribute("data-testid", `${id}-panel-close`);
  const popup = document.querySelector('[role="dialog"]');
  popup?.setAttribute("data-testid", `${id}-close-popup`);
  const footer = popup?.querySelector('[data-slot="dialog-footer"]');
  footer?.querySelector("button:first-child")?.setAttribute("data-testid", `${id}-close-decline`);
  footer?.querySelector("button:last-child")?.setAttribute("data-testid", `${id}-close-action`);
  const commands = [...(target?.querySelectorAll('input[aria-label^="Setup command "]') ?? [])];
  commands.forEach((input, index) => input.setAttribute("data-testid", `${id}-panel-setup-${index}`));
  const openWorktrees = [...(target?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Manage worktrees");
  openWorktrees?.setAttribute("data-testid", `${id}-panel-open-worktrees`);
}

function Fixture({ state }: { state: PageState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [config, setConfig] = useState<ReturnType<typeof installConfig> | null>(null);
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const selected = useUIStore.getState().settingsProjectsSelectedId;
    const tab = useProjectSettingsTabStore.getState().tab;
    const language = useI18nStore.getState();
    const surface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.mobile ? "mobile" : "desktop";
    window.dispatchEvent(new Event("resize"));
    if (state.variant === "rtl") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    useProjectsStore.setState({ projects: state.variant === "empty" ? [] : fixtureProjects, removeProject: () => {} });
    useUIStore.setState({ settingsProjectsSelectedId: state.selected });
    useProjectSettingsTabStore.setState({ tab: state.tab });
    const config = installConfig(state);
    setConfig(config);
    const observer = new MutationObserver(() => tag(state.id));
    observer.observe(document.body, { subtree: true, childList: true });
    return () => {
      observer.disconnect();
      config.restore();
      window.__OPENCHAMBER_SURFACE__ = surface;
      window.dispatchEvent(new Event("resize"));
      useProjectsStore.setState(projects);
      useUIStore.setState({ settingsProjectsSelectedId: selected });
      useProjectSettingsTabStore.setState({ tab });
      if (state.variant === "rtl") useI18nStore.setState(language);
    };
  }, [state]);
  return (
    <LogoProviders>
      <div className="flex h-dvh w-fit flex-col bg-background p-4" data-testid="fixture">
        <div ref={setFrame} className="flex min-h-0 flex-1 flex-col" data-testid={`${state.id}-frame`} dir={state.variant === "rtl" ? "rtl" : "ltr"} style={{ width: state.width }}>
          {state.variant === "worktrees" ? (
            <div className="flex gap-2">
              <button type="button" data-testid={`${state.id}-alpha`} onClick={() => useUIStore.getState().setSettingsProjectsSelectedId("alpha")}>Switch to Alpha</button>
              <button type="button" data-testid={`${state.id}-beta`} onClick={() => useUIStore.getState().setSettingsProjectsSelectedId("beta")}>Switch to Beta</button>
              <button type="button" data-testid={`${state.id}-finish`} onClick={() => config?.finish()}>Finish the pending write</button>
            </div>
          ) : null}
          <div data-testid={state.id} className="min-h-0 flex-1">
            {config && frame ? <OverlayContainerContext.Provider value={frame}><ProjectsPage /></OverlayContainerContext.Provider> : null}
          </div>
        </div>
      </div>
    </LogoProviders>
  );
}

export function ProjectsPageFixture() {
  return <Fixture state={projectsPageStates[0]} />;
}

export const projectsPageFixtures = projectsPageStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
