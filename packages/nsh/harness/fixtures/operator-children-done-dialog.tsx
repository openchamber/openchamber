import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { OperatorChildrenDoneDialog } from "../../src/ui/operator-children-done-dialog";
import type { OperatorChildrenDoneChoice } from "../../src/ui/operator-children-done-dialog";
import { operatorChildrenDoneDialogState } from "../../src/ui/operator-children-done-dialog.states";
import { probe } from "../probe";

export function OperatorChildrenDoneDialogFixture() {
  const state = operatorChildrenDoneDialogState(String(host.params.state ?? ""));
  const question = signal(state.question);
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => ready.set(loaded));

  const answer = (choice: OperatorChildrenDoneChoice) => {
    probe(choice)();
    question.set(null);
  };

  return (
    <View testID="fixture" class="bg-background text-foreground" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {ready() ? (
        <>
          <OperatorChildrenDoneDialog testID={state.id} question={question()} answerOperatorChildrenDoneQuestion={answer} sheet={state.sheet} />
          {question() === null ? <View testID={`${state.id}-dismissed`} class="size-px" /> : null}
        </>
      ) : null}
    </View>
  );
}
