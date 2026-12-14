import { useLayoutEffect, useState } from "react";

import { ProjectRepositorySection } from "@/components/sections/projects/ProjectRepositorySection";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { createProjectIdFromPath } from "@/lib/projectId";
import { useProjectsStore } from "@/stores/useProjectsStore";

import {
  projectRepositoryFixtureLocale,
  projectRepositorySectionStates,
  repositoryFixtureProjects,
} from "../../../src/ui/project-repository-section.states";
import { Tagger } from "./tag";

const loadsByPath = new Map(projectRepositorySectionStates.map(({ props }) => [
  `/api/projects/${encodeURIComponent(createProjectIdFromPath(props.projectRef.path))}/identity`,
  props.load,
]));

function tag(root: HTMLElement) {
  for (const { id } of projectRepositorySectionStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] > section`);
    section?.setAttribute("data-testid", id);
    section?.querySelector("p")?.setAttribute("data-testid", `${id}-description`);
  }
}

export function ProjectRepositorySectionFixture() {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const previousProjects = useProjectsStore.getState().projects;
    const previousLocale = useI18nStore.getState().locale;
    const originalFetch = globalThis.fetch;
    let active = true;
    useProjectsStore.setState({ projects: repositoryFixtureProjects });
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (!loadsByPath.has(url.pathname)) return originalFetch(input, init);

      const load = loadsByPath.get(url.pathname);
      if (load?.state === "ready") return Response.json(load.view);
      if (load?.state === "failed") return new Response(null, { status: 500 });
      return new Promise<Response>(() => {});
    };
    void useI18nStore.getState().setLocale(projectRepositoryFixtureLocale).then((loaded) => {
      if (active) setReady(loaded);
    });

    return () => {
      active = false;
      globalThis.fetch = originalFetch;
      useProjectsStore.setState({ projects: previousProjects });
      void useI18nStore.getState().setLocale(previousLocale);
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {projectRepositorySectionStates.map(({ id, width, direction, props: { projectRef } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ProjectRepositorySection projectRef={projectRef} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
