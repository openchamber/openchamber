import * as React from "react";

import { ProjectConfigErrorToast } from "@/components/projects/ProjectConfigErrorToast";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  BROKEN_PROJECT,
  HEALTHY_PROJECT,
  PROJECT_CONFIG_TOAST_FRAME_HEIGHT,
  projectConfigToastState,
  projectConfigErrorToastStates,
} from "../../../src/ui/project-config-error-toast.states";
import { Tagger } from "./tag";

export function ProjectConfigErrorToastFixture() {
  const { id, width, direction, error, locale } = projectConfigToastState(new URLSearchParams(location.search).get("unit") ?? "");
  const [ready, setReady] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const finish = React.useRef<((success: boolean) => void) | undefined>(undefined);
  const tag = React.useCallback((root: HTMLElement) => {
    const item = root.querySelector("[data-sonner-toast]");
    if (!item) return;
    item.setAttribute("data-testid", id);
    item.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
    item.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
    const description = item.querySelector("[data-description]");
    description?.setAttribute("data-testid", `${id}-description`);
    description?.firstElementChild?.firstElementChild?.setAttribute("data-testid", `${id}-path`);
    description?.firstElementChild?.lastElementChild?.setAttribute("data-testid", `${id}-hint`);
    item.querySelector(".overlay-scrollbar-target")?.setAttribute("data-testid", `${id}-message`);
    item.querySelector("[data-action]")?.setAttribute("data-testid", `${id}-action`);
    item.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
  }, [id]);

  React.useEffect(() => {
    let active = true;
    const initial = useConfigStore.getState();
    useConfigStore.setState({
      activeDirectoryKey: error ? BROKEN_PROJECT : HEALTHY_PROJECT,
      projectConfigErrors: error ? { [BROKEN_PROJECT]: error } : {},
      activateDirectory: () => Promise.resolve(),
      loadProviders: () => Promise.resolve(),
      loadAgents: () => new Promise((resolve) => {
        setPending(true);
        finish.current = (success) => {
          finish.current = undefined;
          if (success) useConfigStore.setState({ projectConfigErrors: {} });
          resolve(success);
          setPending(false);
        };
      }),
    });
    void useI18nStore.getState().setLocale(locale).then((loaded) => {
      if (active) setReady(loaded);
    });
    return () => {
      active = false;
      finish.current?.(false);
      useConfigStore.setState(initial);
    };
  }, [error, locale]);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div data-project-config-toast-frame dir={direction} className="relative bg-background text-foreground" style={{ width, height: PROJECT_CONFIG_TOAST_FRAME_HEIGHT }}>
        <style>{`
          #fixture { width: ${width}px; }
          [data-project-config-toast-frame] [data-sonner-toaster] {
            position: absolute;
            --width: min(356px, ${width - 48}px) !important;
          }
        `}</style>
        {ready ? (
          <>
            <Toaster offset={24} mobileOffset={24} />
            <ProjectConfigErrorToast />
            <div className="flex flex-col items-start gap-2 p-4">
              <Button size="xs" data-testid={`${id}-switch`} onClick={() => {
                const current = useConfigStore.getState().activeDirectoryKey;
                useConfigStore.setState({ activeDirectoryKey: current === BROKEN_PROJECT ? HEALTHY_PROJECT : BROKEN_PROJECT });
              }}>Switch project</Button>
              {pending ? (
                <>
                  <Button size="xs" data-testid={`${id}-fail`} onClick={() => finish.current?.(false)}>Finish with an error</Button>
                  <Button size="xs" data-testid={`${id}-fix`} onClick={() => finish.current?.(true)}>Finish with a fix</Button>
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </I18nProvider>
  );
}

export const projectConfigToastFixtures = projectConfigErrorToastStates.map(({ id }) => [id, ProjectConfigErrorToastFixture] as const);
