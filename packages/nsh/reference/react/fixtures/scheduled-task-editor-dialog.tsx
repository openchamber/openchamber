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

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function tagDialog() {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return;
  tag(dialog, state.id);
  tag(dialog.querySelector('[data-slot="dialog-title"]'), `${state.id}-title`);
  const buttons = Array.from(dialog.querySelectorAll('button:not([data-slot="dialog-close"])'));
  const save = buttons.at(-1);
  const cancel = buttons.at(-2);
  tag(save, `${state.id}-save`);
  tag(cancel, `${state.id}-cancel`);
  tag(cancel?.parentElement?.parentElement, `${state.id}-footer`);
  tag(dialog.querySelector('[aria-label][aria-pressed]'), `${state.id}-auto-accept`);
  tag(dialog.querySelector("#sched-prompt"), `${state.id}-prompt`);
  tag(dialog.querySelector("#sched-name"), `${state.id}-name`);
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
        <DialogTags />
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}
