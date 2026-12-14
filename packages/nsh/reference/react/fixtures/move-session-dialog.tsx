import * as React from "react";

import { MoveSessionDialog } from "@/components/session/MoveSessionDialog";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { MOVE_HOME, MOVE_SOURCE, moveDialogCase, moveSessionDialogStates } from "../../../src/ui/move-session-dialog.states";
import { PortalsInFixture } from "./portals";

type State = ReturnType<typeof moveDialogCase>;

function initialize(state: State) {
  // SAFETY: the picker fixtures read runtime flags, and the detached directory explorer has an empty filesystem response.
  const apis = {
    runtime: { isVSCode: state.isVSCode ?? false },
    files: {
      getHomeDirectory: async () => MOVE_HOME,
      list: async () => ({ directory: MOVE_HOME, entries: [] }),
    },
    git: {},
    sourceControl: {},
  } as RuntimeAPIs;
  registerRuntimeAPIs(apis);
  const projects = state.projects.map((project) => ({
    id: project.id,
    path: project.path,
    label: project.id === "source" ? undefined : project.displayName,
  }));
  useProjectsStore.setState({ projects, manualProjectOrder: projects.map(({ id }) => id) });
  useSessionDisplayStore.setState({ projectSortOrder: "manual" });
  useDirectoryStore.setState({ homeDirectory: MOVE_HOME });
  useGlobalSessionsStore.setState({ entityById: new Map() });
  if (state.rtl) useI18nStore.getState().setLocale("ar");
  return apis;
}

function useTagDialog(state: State) {
  React.useLayoutEffect(() => {
    let choosingStarted = false;
    const tag = () => {
      const dialog = document.querySelector('[data-slot="dialog-content"]');
      if (!dialog) return;
      const title = dialog.querySelector('[data-slot="dialog-title"]');
      if (state.choosing && choosingStarted && title?.textContent !== "Move session") {
        dialog.setAttribute("data-testid", "folder-chooser");
        return;
      }
      dialog.setAttribute("data-testid", state.id);
      title?.setAttribute("data-testid", `${state.id}-title`);
      dialog.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${state.id}-description`);
      const rows = dialog.querySelectorAll<HTMLButtonElement>("button:has(use[href='#oc-folder'])");
      rows.forEach((row, index) => {
        if (state.projects[index]) row.setAttribute("data-testid", `${state.id}-project-${state.projects[index].id}`);
      });
      dialog.querySelector("button use[href='#oc-check']")?.parentElement?.setAttribute("data-testid", `${state.id}-current`);
      const choose = dialog.querySelector<HTMLButtonElement>("button:has(use[href='#oc-folder-add'])");
      choose?.setAttribute("data-testid", `${state.id}-choose`);
      if (state.choosing && choose && !choosingStarted) {
        choosingStarted = true;
        choose.click();
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [state]);
}

function Fixture({ state }: { state: State }) {
  const [apis] = React.useState(() => initialize(state));
  const [open, setOpen] = React.useState(state.open);
  useTagDialog(state);
  React.useEffect(() => () => registerRuntimeAPIs(null), []);
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <MoveSessionDialog open={open} onOpenChange={setOpen} sessionId="child" sourceDirectory={`${MOVE_SOURCE}/`} />
        <PortalsInFixture />
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}

export function MoveSessionDialogFixture() {
  return <Fixture state={moveDialogCase(new URLSearchParams(location.search).get("case") ?? "")} />;
}

export const moveSessionDialogVariants = moveSessionDialogStates.slice(1).map((state) => (
  [`move-session-dialog-${state.id}`, () => <Fixture state={state} />] as const
));
