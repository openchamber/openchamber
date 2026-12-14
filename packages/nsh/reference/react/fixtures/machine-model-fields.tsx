import { useState } from "react";

import { MachineModelFields } from "@/components/sections/providers/MachineModelFields";
import type { Fields } from "@/components/sections/providers/machine-model-fields";
import { MODEL_CAPABILITIES } from "@/components/sections/providers/model-capabilities";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";

import { machineModelFieldsStates, machineModelFixtureLocale, machineModelPriceIDs } from "../../../src/ui/machine-model-fields.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of machineModelFieldsStates) {
    const form = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!form) continue;
    form.setAttribute("data-testid", id);

    for (const [index, name] of ["tools", "image-generation"].entries()) {
      const row = form.children[index];
      row?.setAttribute("data-testid", `${id}-${name}`);
      row?.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${id}-${name}-checkbox`);
    }

    for (const [index, field] of ["input", "output"].entries()) {
      const group = form.children[index + 2];
      group?.setAttribute("data-testid", `${id}-${field}`);
      group?.querySelectorAll("label").forEach((label, kindIndex) => {
        const labelID = `${id}-${field}-${MODEL_CAPABILITIES[kindIndex]}`;
        label.setAttribute("data-testid", labelID);
        label.querySelector("input")?.setAttribute("data-testid", `${labelID}-checkbox`);
      });
    }

    for (const [index, field] of [...machineModelPriceIDs, "variants"].entries()) {
      const row = form.children[index + 4];
      row?.setAttribute("data-testid", `${id}-${field}-row`);
      row?.querySelector("input")?.setAttribute("data-testid", `${id}-${field}`);
    }
  }
}

function ModelEditor({ initial }: { initial: Fields }) {
  const [value, setValue] = useState(initial);
  return <MachineModelFields value={value} onChange={setValue} />;
}

function ModelFrames() {
  const i18n = useI18n();
  return (
    <I18nContext.Provider value={{ ...i18n, locale: machineModelFixtureLocale, t: (key, params) => formatMessage(french, key, params) }}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {machineModelFieldsStates.map(({ id, width, direction, value }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, flexShrink: 0 }}>
            <ModelEditor initial={value} />
          </div>
        ))}
      </div>
    </I18nContext.Provider>
  );
}

export function MachineModelFieldsFixture() {
  return <I18nProvider><ModelFrames /></I18nProvider>;
}
