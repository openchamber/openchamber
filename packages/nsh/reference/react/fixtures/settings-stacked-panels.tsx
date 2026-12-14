import { useState } from "react";

import { SettingsStackedPanels } from "@/components/sections/shared/SettingsStackedPanels";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { settingsDict as arabic } from "@/lib/i18n/messages/ar.settings";

import {
  buttonClass, descriptionClass, descriptionKey, fieldClass, interactiveButtonClass, panelClass, settingsStackedPanelsStates, stackClass,
  type SettingsPanelKey, type SettingsStackedPanelsState,
} from "../../../src/ui/settings-stacked-panels.states";
import { Tag } from "./tag";

function Frame({ state }: { state: SettingsStackedPanelsState }) {
  const { id, width, direction, focusOnShow, switchable, empty } = state;
  const [active, setActive] = useState(state.active);
  const { t } = useI18n();
  const pairingLabel = t("settings.machines.add.pairing");
  const addressLabel = t("settings.machines.add.password");
  const addLabel = t("settings.machines.add.submit");
  const shownID = (key: SettingsPanelKey, part: string) => active === key ? `${id}-${part}` : undefined;
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", flexDirection: "column", gap: 8 }}>
      {switchable ? (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <button type="button" data-testid={`${id}-show-pairing`} className={`${interactiveButtonClass} w-28`} onClick={() => setActive("pairing")}>
            {pairingLabel}
          </button>
          <button type="button" data-testid={`${id}-show-password`} className={`${interactiveButtonClass} w-28`} onClick={() => setActive("password")}>
            {addressLabel}
          </button>
        </div>
      ) : null}
      <Tag id={id}>
        <SettingsStackedPanels
          className={stackClass}
          active={active}
          focusOnShow={focusOnShow}
          panels={empty ? [] : [
            ["pairing", (
              <div data-testid={shownID("pairing", "pairing-panel")} className={panelClass}>
                <input className={fieldClass} data-testid={shownID("pairing", "pairing-field")} aria-label={pairingLabel} />
                <button type="button" data-testid={shownID("pairing", "pairing-add")} className={interactiveButtonClass}>{addLabel}</button>
              </div>
            )],
            ["password", (
              <div data-testid={shownID("password", "password-panel")} className={panelClass}>
                <p data-testid={shownID("password", "description")} className={descriptionClass}>
                  {direction === "rtl" ? arabic[descriptionKey] : t(descriptionKey)}
                </p>
                <input type="hidden" />
                <input disabled className={fieldClass} data-testid={shownID("password", "address-field")} aria-label={addressLabel} />
                <textarea className={fieldClass} data-testid={shownID("password", "password-field")} aria-label={t("settings.machines.add.passwordLabel")} />
                <button type="button" disabled data-testid={shownID("password", "password-add")} className={`${buttonClass} opacity-50`}>{addLabel}</button>
              </div>
            )],
          ]}
        />
      </Tag>
    </div>
  );
}

export function SettingsStackedPanelsFixture() {
  const column = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 } as const;
  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={column}>{settingsStackedPanelsStates.slice(0, 3).map((state) => <Frame key={state.id} state={state} />)}</div>
        <div style={column}>{settingsStackedPanelsStates.slice(3).map((state) => <Frame key={state.id} state={state} />)}</div>
      </div>
    </I18nProvider>
  );
}
