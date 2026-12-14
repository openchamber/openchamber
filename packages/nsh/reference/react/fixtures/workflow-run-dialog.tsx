import * as React from "react";

import { WorkflowRunDialog } from "@/components/chat/workflows/WorkflowRunDialog";
import type { WorkflowRunRequest } from "@/components/chat/workflows/WorkflowRunDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { WORKFLOW_RUN_FAILURE, workflowRunDialogState } from "../../../src/ui/workflow-run-dialog.states";

const state = workflowRunDialogState(new URLSearchParams(location.search).get("unit") ?? undefined);

const request: WorkflowRunRequest = {
  title: state.title,
  notes: state.notes,
  spec: state.spec,
  from: state.from,
  run: () => {
    if (state.run === "pending") return new Promise<void>(() => undefined);
    if (state.run === "reject") return Promise.reject(new Error(WORKFLOW_RUN_FAILURE));
    return Promise.resolve();
  },
};

function tag(root: ParentNode, selector: string, id: string) {
  root.querySelector(selector)?.setAttribute("data-testid", id);
}

function tagDialog(frame: HTMLElement) {
  const id = state.id;
  tag(frame, '[data-slot="dialog-overlay"]', `${id}-backdrop`);
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", `${id}-popup`);
  tag(popup, '[data-slot="dialog-header"]', `${id}-header`);
  tag(popup, '[data-slot="dialog-title"]', `${id}-title`);
  tag(popup, '[data-slot="dialog-close"]', `${id}-close`);
  const description = popup.querySelector('[data-slot="dialog-description"]');
  description?.setAttribute("data-testid", `${id}-description`);
  Array.from(description?.children ?? []).forEach((note, index) => note.setAttribute("data-testid", `${id}-note-${index}`));
  tag(popup, '[data-slot="dialog-footer"]', `${id}-footer`);
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
  buttons[1]?.setAttribute("data-testid", `${id}-confirm`);
  const form = popup.querySelector("form");
  form?.setAttribute("data-testid", `${id}-form`);
  const names = Object.keys(state.spec ?? {});
  Array.from(form?.children ?? []).forEach((field, index) => {
    const name = names[index];
    if (!name) return;
    field.setAttribute("data-testid", `${id}-arg-${name}`);
    const control = field.querySelector('[data-slot="select-trigger"], [role="switch"], input:not([type="hidden"])');
    const textarea = field.querySelector("textarea");
    const controlID = `${id}-arg-${name}-control`;
    control?.setAttribute("data-testid", `${id}-arg-${name}-control`);
    if (textarea) {
      field.lastElementChild?.setAttribute("data-testid", controlID);
      textarea.setAttribute("data-testid", `${controlID}-field`);
      tag(field, '[role="separator"]', `${controlID}-resize`);
    }
    if (control?.getAttribute("role") === "switch") {
      control.firstElementChild?.setAttribute("data-testid", `${controlID}-thumb`);
    }
    if (control?.getAttribute("aria-expanded") === "true") {
      popup.querySelectorAll('[data-slot="select-content"] [role="option"]').forEach((option) => {
        option.setAttribute("data-testid", `${controlID}-item-${option.textContent}`);
      });
    }
  });
  const error = form ? form.nextElementSibling : popup.querySelector('[data-slot="dialog-header"]')?.nextElementSibling;
  if (error?.tagName === "P") error.setAttribute("data-testid", `${id}-error`);
}

function WorkflowRunDialogExample() {
  const { t, locale, setLocale } = useI18n();
  const language = state.locale ?? "en";
  const [current, setRequest] = React.useState<WorkflowRunRequest | null>(request);
  React.useEffect(() => {
    void setLocale(language);
  }, [setLocale, language]);
  if (locale !== language) return null;
  return (
    <>
      <WorkflowRunDialog request={current} onClose={() => setRequest(null)} />
      {current === null ? (
        <Button data-testid={`${state.id}-reopen`} onClick={() => setRequest({ ...request })}>
          {t("workflows.panel.saved.confirmAction")}
        </Button>
      ) : null}
    </>
  );
}

export function WorkflowRunDialogFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    if (!frame) return;
    const run = () => {
      observer.disconnect();
      tagDialog(frame);
      observer.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div
      ref={setFrame}
      dir={state.direction}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: "100vw", height: "100vh" }}
    >
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <WorkflowRunDialogExample />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
