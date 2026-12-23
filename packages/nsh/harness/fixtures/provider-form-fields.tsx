import { signal, untracked, View } from "nsh";

import type { FormValue } from "@/lib/opencode/model";

import { ProviderFormFields } from "../../src/ui/provider-form-fields";
import { providerFormFieldsStates } from "../../src/ui/provider-form-fields.states";
import type { ProviderFormFieldsState } from "../../src/ui/provider-form-fields.states";
import { probe } from "../probe";

function Frame(props: { state: ProviderFormFieldsState }) {
  const values = signal<Record<string, FormValue>>({ ...props.state.values });
  const { id, width, direction, fields } = props.state;
  return (
    <View testID={id} class="gap-3" style={{ width, direction }}>
      <ProviderFormFields
        testID={id}
        fields={fields}
        values={values()}
        onChange={(key, value) => {
          probe(`${id}:change:${key}:${String(value)}`)();
          values.set({ ...untracked(values), [key]: value });
        }}
        onOpenExternalUrl={(url) => probe(`${id}:open:${url}`)()}
      />
    </View>
  );
}

export function ProviderFormFieldsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {providerFormFieldsStates.map((state) => (
        <Frame state={state} />
      ))}
    </View>
  );
}
