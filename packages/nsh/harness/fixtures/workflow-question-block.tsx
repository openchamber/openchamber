import { signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { WorkflowQuestionBlock } from "../../src/ui/workflow-question-block";
import type { WorkflowQuestionBlockProps } from "../../src/ui/workflow-question-block";
import { workflowQuestionBlockColumns, workflowQuestionBlockFailure, workflowQuestionBlockToastID } from "../../src/ui/workflow-question-block.states";
import type { WorkflowQuestionBlockState } from "../../src/ui/workflow-question-block.states";
import { probe } from "../probe";

function Frame({ state }: { state: WorkflowQuestionBlockState }) {
  const run = signal(state.props.run);
  const answerWorkflowQuestion: NonNullable<WorkflowQuestionBlockProps["answerWorkflowQuestion"]> = async (target, { key, ...answer }) => {
    probe(`answer:${target.id}:${key}`)();
    probe(`payload:${target.id}:${key}:${JSON.stringify(answer)}`)();
    if (state.response === "reject") throw new Error(workflowQuestionBlockFailure);
    if (state.response === "hold") return new Promise<void>(() => {});
    run.set({ ...target, questions: target.questions.map((question) => question.key === key ? { ...question, answer } : question) });
  };

  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <View testID={run() === state.props.run ? state.id : `${state.id}-answered`} class="flex-col">
        <WorkflowQuestionBlock run={run()} testID={state.id} answerWorkflowQuestion={answerWorkflowQuestion} />
      </View>
    </View>
  );
}

export function WorkflowQuestionBlockFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {workflowQuestionBlockColumns.map((states) => (
        <View class="gap-3">
          {states.map((state) => <Frame state={state} />)}
        </View>
      ))}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": workflowQuestionBlockToastID }} />
    </View>
  );
}
