import { host, platform, signal, View } from "nsh";

import type { FormState } from "@/components/chat/uiBlocks/blockForm";
import type { UiBlockFieldValue } from "@/components/chat/uiBlocks/answer";

import { Choice } from "../../src/ui/choice-field";
import { choiceFieldStates } from "../../src/ui/choice-field.states";
import type { ChoiceFieldState } from "../../src/ui/choice-field.states";
import { probe } from "../probe";

function Field(props: { state: ChoiceFieldState }) {
  const { id, props: blockProps, initial, note, disabled } = props.state;
  const values = signal<Record<string, UiBlockFieldValue>>(initial === null ? {} : { [blockProps.name]: initial });
  const notes = signal<ReadonlyMap<string, string>>(note ? new Map([[blockProps.name, note]]) : new Map());
  const form = (): FormState => ({
    values: values(),
    setValue: (name, value) => {
      probe(`${id}:set:${Array.isArray(value) ? value.join("|") : String(value)}`)();
      values.set({ ...values(), [name]: value });
    },
    press: () => {},
    disabled,
    chosen: new Map(),
    folds: false,
    titles: new Set(),
    notes: new Map(),
    setNote: () => {},
    answerWithNote: () => {},
    reopen: () => {},
    fieldNotes: notes(),
    setFieldNote: (name, next) => notes.set(new Map(notes()).set(name, next)),
  });
  return <Choice testID={id} props={blockProps} form={form()} />;
}

export function ChoiceFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {choiceFieldStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Field state={state} />
        </View>
      ))}
    </View>
  );
}
