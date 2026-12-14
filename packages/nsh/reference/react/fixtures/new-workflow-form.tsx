import { NewWorkflowForm } from "@/components/chat/workflows/NewWorkflowForm";
import { I18nProvider } from "@/lib/i18n";
import { useWorkflowPanelStore } from "@/lib/workflows/panel";
import { useConfigStore } from "@/stores/useConfigStore";

import { NEW_WORKFLOW_FORM_DIRECTORY, NEW_WORKFLOW_FORM_MODEL, newWorkflowFormStates } from "../../../src/ui/new-workflow-form.states";
import { Tag, Tagger } from "./tag";

useConfigStore.setState({ currentProviderId: NEW_WORKFLOW_FORM_MODEL.providerId, currentModelId: NEW_WORKFLOW_FORM_MODEL.modelId, currentVariant: "high", currentAgentName: "build" });
useWorkflowPanelStore.setState({ draftByForm: Object.fromEntries(newWorkflowFormStates.map((state) => [state.id, state.draft])) });

const STARTS = ["manual", "schedule", "event"];

const tagControls = (root: HTMLElement) => {
  for (const { id } of newWorkflowFormStates) {
    const form = root.querySelector(`[data-testid="${id}"]`);
    if (!form) continue;
    form.querySelectorAll('[role="radio"]').forEach((radio, index) => radio.setAttribute("data-testid", `${id}-start-${STARTS[index]}`));
    form.querySelector("textarea")?.setAttribute("data-testid", `${id}-task-field`);
    form.querySelector("input")?.setAttribute("data-testid", `${id}-when`);
    const buttons = form.querySelectorAll("form > div:last-child > button");
    buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
    buttons[1]?.setAttribute("data-testid", `${id}-create`);
  }
};

export function NewWorkflowFormFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {newWorkflowFormStates.map(({ id, width, height, direction, edit }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
            <Tag id={id}>
              <NewWorkflowForm directory={NEW_WORKFLOW_FORM_DIRECTORY} edit={edit} form={id} lead={null} onDone={() => undefined} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
