import { useEffect, useLayoutEffect, useState } from "react";

import { ProjectEditDialog } from "@/components/layout/ProjectEditDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { projectEditDialogState, projectEditTabNames } from "../../../src/ui/project-edit-dialog.states";
import type { ProjectEditDialogState } from "../../../src/ui/project-edit-dialog.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function ProjectEditDialogFrame({ state }: { state: ProjectEditDialogState }) {
  const { id, props } = state;
  const { locale, t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(props.open);
  const destination = useUIStore((store) => store.worktreesPageProjectId);

  useLayoutEffect(() => {
    const fetch = globalThis.fetch;
    const { projects } = useProjectsStore.getState();
    const initialUI = useUIStore.getState();
    useUIStore.setState({ worktreesPageProjectId: null });
    useProjectsStore.setState({ projects: props.project ? [props.project] : [] });
    globalThis.fetch = (input, init) => {
      const source = input instanceof Request ? input.url : String(input);
      const url = new URL(source, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/api/")) return new Promise<Response>(() => {});
      return fetch(input, init);
    };
    return () => {
      globalThis.fetch = fetch;
      useProjectsStore.setState({ projects });
      useUIStore.setState(initialUI);
    };
  }, [props.project]);

  useEffect(() => {
    if (locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [locale, state.locale]);

  return (
    <div ref={setFrame} style={{ width: state.width, height: state.height, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
        <Button data-testid={`${id}-trigger`} size="sm" variant="outline" onClick={() => setOpen(true)}>
          {t("sessions.sidebar.project.actions.edit")}
        </Button>
        {destination ? <div data-testid={`${id}-destination`}>{destination}</div> : null}
      </div>
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <ProjectEditDialog {...props} open={open} onOpenChange={setOpen} onSave={() => undefined} />
          <Tagger apply={() => {
            const dialog = frame.querySelector('[data-slot="dialog-content"]');
            dialog?.setAttribute("data-testid", id);
            if (dialog?.firstElementChild?.classList.contains("@container")) {
              dialog.firstElementChild.setAttribute("data-testid", `${id}-panel`);
            }
            dialog?.querySelector('[data-slot="dialog-close"]')?.setAttribute("data-testid", `${id}-close`);
            frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
            dialog?.querySelector('input[data-settings-item="projects.name"]')?.setAttribute("data-testid", `${id}-panel-header-name`);
            for (const tab of projectEditTabNames) {
              const name = t(`settings.projects.tab.${tab}`);
              const element = [...(dialog?.querySelectorAll('[role="tab"]') ?? [])].find((node) => node.textContent?.trim().startsWith(name));
              element?.setAttribute("data-testid", `${id}-panel-tabs-${tab}`);
            }
            const manage = t("sessions.sidebar.project.actions.manageWorktrees");
            [...(dialog?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.trim() === manage)
              ?.setAttribute("data-testid", `${id}-panel-worktrees-manage-open`);
          }} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function ProjectEditDialogFixture() {
  const requested = new URLSearchParams(location.search).get("state")
    ?? (location.hash.slice(1) || new URLSearchParams(location.search).get("unit"));
  return (
    <LogoProviders>
      <ProjectEditDialogFrame state={projectEditDialogState(requested ?? undefined)} />
    </LogoProviders>
  );
}
