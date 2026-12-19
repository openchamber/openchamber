import { signal, View } from "nsh";
import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";

import { FormFieldControl } from "../../src/ui/form-field-control";
import { formFieldControlStates } from "../../src/ui/form-field-control.states";
import type { FormFieldControlState } from "../../src/ui/form-field-control.states";
import { probe } from "../probe";

function State(props: { state: FormFieldControlState }) {
  const state = props.state;
  const values = signal<FormValues>({ ...initialFormValues([state.field]), ...state.values });
  const update = (key: string, patch: Partial<FormValues[string]>) => {
    probe(`${state.id}:updateValue:${key}:${JSON.stringify(patch)}`)();
    const current = values();
    values.set({ ...current, [key]: { ...valueOf(current, key), ...patch } });
  };
  return () => (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <FormFieldControl
        testID={state.id}
        field={state.field}
        values={values()}
        missing={state.missing ?? []}
        showErrors={state.showErrors ?? false}
        isResponding={state.isResponding ?? false}
        updateValue={update}
        enterSends
        onTextEnter={(shortcut) => probe(`${state.id}:onTextEnter:${shortcut ? "shortcut" : "plain"}`)()}
      />
    </View>
  );
}

export function FormFieldControlFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {formFieldControlStates.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
