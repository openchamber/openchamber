import { useState } from "react";

import { PinField } from "@/components/chat/sharePages/received/PinField";
import { formatMessage } from "@/lib/i18n";
import { LOCALES } from "@/lib/i18n/runtime";
import { dict } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";

import { pinFieldStates, type PinFieldState } from "../../../src/ui/pin-field.states";

function Frame({ state }: { state: PinFieldState }) {
  const { id, width, direction, props, afterComplete } = state;
  const [disabled, setDisabled] = useState(props.disabled);
  const [invalid, setInvalid] = useState(props.invalid);
  const [resetKey, setResetKey] = useState(props.resetKey);

  return (
    <div
      dir={direction}
      data-testid={`${id}-frame`}
      style={{ width }}
      ref={(frame) => {
        const group = frame?.firstElementChild;
        group?.setAttribute("data-testid", id);
        group?.querySelectorAll("input").forEach((input, index) => {
          input.setAttribute("data-testid", `${id}-digit-${index + 1}`);
        });
      }}
    >
      <PinField
        disabled={disabled}
        invalid={invalid}
        resetKey={resetKey}
        onComplete={() => {
          if (afterComplete === "disable") setDisabled(true);
          if (afterComplete === "reset") {
            setInvalid(true);
            setResetKey((current) => (current ?? 0) + 1);
          }
        }}
      />
    </div>
  );
}

export function PinFieldFixture() {
  return (
    <I18nContext.Provider value={{
      locale: "ar",
      direction: "rtl",
      locales: LOCALES,
      setLocale: () => undefined,
      label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
      t: (key, params) => formatMessage(dict, key, params),
    }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {pinFieldStates.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nContext.Provider>
  );
}
