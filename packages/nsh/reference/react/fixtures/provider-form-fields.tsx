import { useState } from "react";

import { ProviderFormFields } from "@/components/sections/providers/ProviderFormFields";
import { I18nProvider } from "@/lib/i18n";
import type { FormValue } from "@/lib/opencode/model";

import { providerFormFieldsStates } from "../../../src/ui/provider-form-fields.states";
import type { ProviderFormFieldsState } from "../../../src/ui/provider-form-fields.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of providerFormFieldsStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${state.id}"]`);
    if (!frame) continue;
    const blocks = [...frame.children];
    const shown = state.fields;
    blocks.forEach((block, index) => {
      const field = shown[index];
      if (!field) return;
      const id = `${state.id}-${field.key}`;
      tag(block, id);
      tag(block.querySelector("label"), `${id}-label`);
      tag(block.querySelector("p"), `${id}-description`);
      tag(block.querySelector('[data-slot="select-trigger"]'), `${id}-select`);
      tag(block.querySelector('input[type="checkbox"]'), `${id}-checkbox`);
      const inputs = block.querySelectorAll('input:not([type="checkbox"])');
      tag(inputs[0], field.type === "string" && field.custom ? `${id}-other` : `${id}-input`);
      if (field.type === "external") tag(block.querySelector("button"), `${id}-open`);
    });
  }
};

function Frame({ state }: { state: ProviderFormFieldsState }) {
  const [values, setValues] = useState<Record<string, FormValue>>({ ...state.values });
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width, display: "flex", flexDirection: "column", gap: 16 }}>
      <ProviderFormFields fields={state.fields} values={values} onChange={(key, value) => setValues((prev) => ({ ...prev, [key]: value }))} />
    </div>
  );
}

export function ProviderFormFieldsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerFormFieldsStates.map((state) => (
          <Frame key={state.id} state={state} />
        ))}
        <Tagger apply={tagAll} />
        <PortalsInFixture />
      </div>
    </I18nProvider>
  );
}
