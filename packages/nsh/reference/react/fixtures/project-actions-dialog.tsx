import { useLayoutEffect } from "react";

import { ProjectActionsDialog } from "@/components/layout/ProjectActionsDialog";
import { ProjectActionsRunnerContext } from "@/components/layout/projectActionsRunnerContext";
import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  fixtureProjectActionRuns,
  fixtureProjectActions,
  fixtureShownActionId,
  PROJECT_ACTIONS_DIALOG_ID,
  PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID,
} from "../../../src/ui/project-actions-dialog.states";
import { Tagger } from "./tag";

const noop = () => undefined;

const runner: ProjectActionsRunner = {
  available: true,
  actions: fixtureProjectActions,
  shown: fixtureProjectActions.find((action) => action.id === fixtureShownActionId) ?? null,
  isLoading: false,
  observe: () => noop,
  runOf: (action) => fixtureProjectActionRuns.get(action.id) ?? null,
  select: noop,
  run: noop,
  stop: noop,
  toggle: noop,
  openSettings: noop,
};

const noProject: ProjectActionsRunner = { ...runner, available: false, actions: [], shown: null, runOf: () => null };

useUIStore.setState({ isProjectActionsDialogOpen: true });

function AdoptDialog() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child !== fixture && child.querySelector("[cmdk-root]")) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

const tagAll = (root: HTMLElement) => {
  root.querySelectorAll("[cmdk-root]").forEach((command) => {
    const id = command.querySelector("[cmdk-item]") ? PROJECT_ACTIONS_DIALOG_ID : PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID;
    command.closest('[role="dialog"]')?.setAttribute("data-testid", id);
    command.querySelectorAll("[cmdk-item]").forEach((item) => {
      const value = item.getAttribute("data-value");
      if (value) item.setAttribute("data-testid", `${id}-command-${value}`);
    });
    command.querySelector('[aria-hidden="true"].border-t')?.setAttribute("data-testid", `${id}-footer`);
  });
};

export function ProjectActionsDialogFixture() {
  return (
    <I18nProvider>
      <ProjectActionsRunnerContext.Provider value={noProject}>
        <ProjectActionsDialog />
      </ProjectActionsRunnerContext.Provider>
      <ProjectActionsRunnerContext.Provider value={runner}>
        <div style={{ width: 1280, height: 800 }}>
          <ProjectActionsDialog />
        </div>
        <AdoptDialog />
        <Tagger apply={tagAll} />
      </ProjectActionsRunnerContext.Provider>
    </I18nProvider>
  );
}
