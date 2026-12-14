import * as React from "react";

import { ScheduledTaskEditorDialog } from "@/components/session/ScheduledTaskEditorDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { SCHEDULED_TASK_EDITOR_FRAME, SCHEDULED_TASK_PROJECT, scheduledTaskEditorStateOf } from "../../../src/ui/scheduled-task-editor-dialog.states";
import { PortalsInFixture } from "./portals";

const state = scheduledTaskEditorStateOf(new URLSearchParams(window.location.search).get("state"));

useProjectsStore.setState({ projects: [SCHEDULED_TASK_PROJECT] });
useUIStore.setState({ isMobile: state.mobile });

function tagDialog() {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return;
  dialog.setAttribute("data-testid", state.id);
  dialog.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${state.id}-title`);
  const buttons = Array.from(dialog.querySelectorAll("button"));
  const save = buttons.at(-1);
  const cancel = buttons.at(-2);
  save?.setAttribute("data-testid", `${state.id}-save`);
  cancel?.setAttribute("data-testid", `${state.id}-cancel`);
  cancel?.parentElement?.parentElement?.setAttribute("data-testid", `${state.id}-footer`);
  dialog.querySelector('[aria-label][aria-pressed]')?.setAttribute("data-testid", `${state.id}-auto-accept`);
  dialog.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-prompt`);
  dialog.querySelector("#sched-name")?.setAttribute("data-testid", `${state.id}-name`);
}

function DialogTags() {
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(tagDialog);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    tagDialog();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ScheduledTaskEditorDialogFixture() {
  const [open, setOpen] = React.useState(true);
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <DialogTags />
        <div dir={state.direction} style={SCHEDULED_TASK_EDITOR_FRAME}>
          <ScheduledTaskEditorDialog
            open={open}
            task={state.task}
            projectId={SCHEDULED_TASK_PROJECT.id}
            scopes={state.scopes}
            onOpenChange={setOpen}
            onSave={async () => undefined}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
