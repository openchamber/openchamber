import { useState } from "react";
import { SettingsColorField } from "@/components/sections/shared/SettingsColorField";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { arabicColorFieldLabels, settingsColorFieldStates } from "../../../src/ui/settings-color-field.states";
import { Tagger } from "./tag";

function ColorFieldFrame({ state }: { state: (typeof settingsColorFieldStates)[number] }) {
  const { id, props, direction, width, disabled } = state;
  const [value, setValue] = useState(props.value);
  const { t } = useI18n();
  const Frame = disabled ? "fieldset" : "div";
  return (
    <Frame disabled={disabled} dir={direction ?? "ltr"} data-testid={`${id}-frame`} style={{ width, minInlineSize: 0, margin: 0, padding: 0, border: 0 }}>
      <SettingsColorField
        {...props}
        value={value}
        onChange={setValue}
        labels={direction === "rtl" ? arabicColorFieldLabels : {
          empty: t("settings.projects.appearance.colorNone"),
          swatch: (color) => t("settings.projects.appearance.colorSwatchAria", { color }),
          custom: t("settings.projects.appearance.colorCustomAria"),
          hex: t("settings.projects.appearance.colorHexAria"),
        }}
      />
    </Frame>
  );
}

function tagColorFields(root: HTMLElement) {
  for (const { id } of settingsColorFieldStates) {
    const field = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!field) continue;
    field.setAttribute("data-testid", id);
    const buttons = Array.from(field.querySelectorAll(":scope > button"));
    buttons[0]?.setAttribute("data-testid", `${id}-empty`);
    buttons.at(-1)?.setAttribute("data-testid", `${id}-custom`);
    buttons.slice(1, -1).forEach((button, index) => button.setAttribute("data-testid", `${id}-preset-${index}`));
    field.querySelector(':scope > span[aria-hidden="true"]')?.setAttribute("data-testid", `${id}-legacy`);
    field.querySelector(':scope > input[data-slot="input"]')?.setAttribute("data-testid", `${id}-hex`);
  }
}

export function SettingsColorFieldFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {settingsColorFieldStates.map((state) => <ColorFieldFrame key={state.id} state={state} />)}
      </div>
      <Tagger apply={tagColorFields} />
    </I18nProvider>
  );
}
