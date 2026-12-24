import * as React from "react";

import { FormContext, type FormState } from "@/components/chat/uiBlocks/blockForm";
import type { UiBlockFieldValue } from "@/components/chat/uiBlocks/answer";
import { Choice } from "@/components/chat/uiBlocks/ChoiceField";
import { I18nProvider } from "@/lib/i18n";

import { choiceFieldStates } from "../../../src/ui/choice-field.states";
import type { ChoiceFieldState } from "../../../src/ui/choice-field.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of choiceFieldStates) {
    const unit = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!unit) continue;
    unit.setAttribute("data-testid", id);
    const group = unit.querySelector('[role="radiogroup"], [role="group"]');
    group?.setAttribute("data-testid", `${id}-options`);
    [...(group?.children ?? [])].forEach((option, index) => {
      option.setAttribute("data-testid", `${id}-option-${index}`);
      option.querySelector('.oc-choice-radio, [role="checkbox"]')?.setAttribute("data-testid", `${id}-option-${index}-control`);
      option.querySelector(":scope > div.ps-\\[22px\\]")?.setAttribute("data-testid", `${id}-option-${index}-description`);
    });
    const header = unit.firstElementChild?.getAttribute("role") ? null : unit.firstElementChild;
    header?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-label`);
    header?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-note-toggle`);
    unit.querySelector("textarea")?.setAttribute("data-testid", `${id}-note`);
  }
}

function Field({ state }: { state: ChoiceFieldState }) {
  const [values, setValues] = React.useState<Record<string, UiBlockFieldValue>>(
    state.initial === null ? {} : { [state.props.name]: state.initial },
  );
  const [notes, setNotes] = React.useState<ReadonlyMap<string, string>>(
    state.note ? new Map([[state.props.name, state.note]]) : new Map(),
  );
  const form: FormState = {
    values,
    setValue: (name, value) => setValues((current) => ({ ...current, [name]: value })),
    press: () => {},
    disabled: state.disabled,
    chosen: new Map(),
    folds: false,
    titles: new Set(),
    notes: new Map(),
    setNote: () => {},
    answerWithNote: () => {},
    reopen: () => {},
    fieldNotes: notes,
    setFieldNote: (name, next) => setNotes((current) => new Map(current).set(name, next)),
  };
  return (
    <FormContext.Provider value={form}>
      <Choice props={state.props} />
    </FormContext.Provider>
  );
}

export function ChoiceFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {choiceFieldStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Field state={state} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
