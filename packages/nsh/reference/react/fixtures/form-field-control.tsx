import { useState } from "react";

import { FormFieldControl } from "@/components/chat/FormFieldControl";
import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";
import { I18nProvider } from "@/lib/i18n";

import { formFieldControlStates } from "../../../src/ui/form-field-control.states";
import type { FormFieldControlState } from "../../../src/ui/form-field-control.states";
import { Tag, Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const state of formFieldControlStates) {
    const control = root.querySelector(`[data-testid="${state.id}"]`);
    if (!control) continue;
    const field = state.field;
    const options = "options" in field ? (field.options ?? []) : [];
    const buttons = [...control.querySelectorAll(":scope > button, :scope > div > button")];
    if (field.type === "boolean") buttons[0]?.setAttribute("data-testid", `${state.id}-boolean`);
    if (field.type === "string" || field.type === "multiselect") {
      options.forEach((_, index) => buttons[index]?.setAttribute("data-testid", `${state.id}-option-${index}`));
      if (field.custom) buttons[options.length]?.setAttribute("data-testid", `${state.id}-other`);
    }
    control.querySelector("a")?.setAttribute("data-testid", `${state.id}-link`);
    control.querySelector("input")?.setAttribute("data-testid", `${state.id}-number`);
    control.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-text`);
  }
};

function State({ state }: { state: FormFieldControlState }) {
  const [values, setValues] = useState<FormValues>(() => ({ ...initialFormValues([state.field]), ...state.values }));
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <Tag id={state.id}>
        <FormFieldControl
          field={state.field}
          values={values}
          missing={state.missing ?? []}
          showErrors={state.showErrors ?? false}
          isResponding={state.isResponding ?? false}
          updateValue={(key, patch) => setValues((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }))}
          onTextKeyDown={() => undefined}
        />
      </Tag>
    </div>
  );
}

export function FormFieldControlFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {formFieldControlStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
