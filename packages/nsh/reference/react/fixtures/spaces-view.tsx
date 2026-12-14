import { useLayoutEffect, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { SpacesView } from "@/components/views/SpacesView";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { currentSpaces, spacesProject, spacesViewState, staleReadFailure } from "../../../src/ui/spaces-view.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const state = spacesViewState(new URLSearchParams(location.search).get("state") ?? "");
const route = "/api/openchamber/spaces";

export function SpacesViewFixture() {
  const [visible, setVisible] = useState(false);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const { projects } = useProjectsStore.getState();
    const { spacesPageProjectId } = useUIStore.getState();
    const { journey } = useSpacesStore.getState();
    useProjectsStore.setState({ projects: state.hasProject ? [spacesProject] : [] });
    useUIStore.setState({ spacesPageProjectId: spacesProject.id });
    useSpacesStore.setState({ journey: state.mode === "stale" ? new Map(currentSpaces.map((entry) => [entry.id, entry])) : null });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      switch (url.pathname) {
        case route:
          if (state.mode === "loading") return new Promise<Response>(() => undefined);
          if (state.mode === "failed" || state.mode === "stale") return Promise.resolve(Response.json({ code: "space_request_failed", message: staleReadFailure }, { status: 500 }));
          if (state.mode === "known-error") return Promise.resolve(Response.json({ code: "docker_cli_missing", message: staleReadFailure }, { status: 503 }));
          return Promise.resolve(Response.json({ spaces: state.mode === "list" ? currentSpaces : [] }));
        case `${route}/places`: return Promise.resolve(Response.json({ places: [] }));
        case `${route}/logins`: return Promise.resolve(Response.json({ logins: [] }));
        case `${route}/custom-providers`:
        case `${route}/catalog-providers`: return Promise.resolve(Response.json({ providers: [] }));
        default:
          if (url.pathname.startsWith(`${route}/`)) return Promise.resolve(Response.json({ code: "fixture_unavailable", message: "Fixture request unavailable" }, { status: 404 }));
          return original(input, init);
      }
    };
    setVisible(true);
    return () => {
      globalThis.fetch = original;
      useProjectsStore.setState({ projects });
      useUIStore.setState({ spacesPageProjectId });
      useSpacesStore.setState({ journey });
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <div data-testid={`${state.id}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ position: "relative", width: state.width, height: 440 }}>
            <Tag id={state.id}>{visible ? <SpacesView /> : null}</Tag>
          </div>
          <Tagger apply={(root) => {
            const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
            const label = useI18nStore.getState().dictionary["spaces.page.new"];
            [...frame?.querySelectorAll("button") ?? []].find((node) => node.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-new`);
          }} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
