import { host, signal, View } from "nsh";

import type { NewWorkflowDraft } from "@/lib/workflows/newWorkflow";
import { useConfigStore } from "@/stores/useConfigStore";

import { NewWorkflowForm } from "../../src/ui/new-workflow-form";
import { NEW_WORKFLOW_FORM_DIRECTORY, NEW_WORKFLOW_FORM_MODEL, newWorkflowFormStates } from "../../src/ui/new-workflow-form.states";
import type { NewWorkflowFormState } from "../../src/ui/new-workflow-form.states";
import { probe } from "../probe";

function FormFrame(props: { state: NewWorkflowFormState }) {
  const { id, width, height, direction, edit } = props.state;
  const draft = signal<NewWorkflowDraft>(props.state.draft);
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <NewWorkflowForm
        testID={id}
        directory={NEW_WORKFLOW_FORM_DIRECTORY}
        edit={edit}
        form={id}
        onDone={(sessionId) => probe(`${id}:onDone:${sessionId ?? "null"}`)()}
        draft={draft()}
        patchDraft={(change) => draft.set({ ...draft(), ...change })}
        startNewWorkflowSession={async (request, sender, labels, title) => {
          probe(`${id}:start:${request.start}:${request.edit ?? "new"}`)();
          probe(`${id}:request:${request.task}|${request.when}|${request.timezone}`)();
          probe(`${id}:sender:${sender.directory}|${sender.providerID}/${sender.modelID}|${sender.agent ?? ""}|${sender.variant ?? ""}`)();
          probe(`${id}:labels:${labels.title}|${labels.when}|${title}`)();
          if (host.params.failStart === "true") throw new Error("server refused");
          return "ses_workflow";
        }}
      />
    </View>
  );
}

export function NewWorkflowFormFixture() {
  useConfigStore.setState({ currentProviderId: NEW_WORKFLOW_FORM_MODEL.providerId, currentModelId: NEW_WORKFLOW_FORM_MODEL.modelId, currentVariant: "high", currentAgentName: "build" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {newWorkflowFormStates.map((state) => (
        <FormFrame state={state} />
      ))}
    </View>
  );
}
