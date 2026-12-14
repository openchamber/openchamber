import { useState } from "react";

import { MachineProviderLogoControl } from "@/components/sections/providers/MachineProviderLogoControl";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { dict } from "@/lib/i18n/messages/de";
import { dict as english } from "@/lib/i18n/messages/en";
import { LOCALE_LABEL_KEYS, LOCALES } from "@/lib/i18n/runtime";
import { formatMessage } from "@/lib/i18n/store";

import {
  machineProviderLogoControlLocale,
  machineProviderLogoControlStates,
  machineProviderLogoPreview,
} from "../../../src/ui/machine-provider-logo-control.states";
import type { MachineProviderLogoControlState } from "../../../src/ui/machine-provider-logo-control.states";
import { Tagger } from "./tag";

const dictionary = { ...english, ...dict };
const i18n: I18nContextValue = {
  locale: machineProviderLogoControlLocale,
  direction: "ltr",
  locales: LOCALES,
  setLocale: () => {},
  label: (locale) => formatMessage(dictionary, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(dictionary, key, params),
};

function tag(root: HTMLElement) {
  for (const { id } of machineProviderLogoControlStates) {
    const prefix = `${id}-controls`;
    const state = root.querySelector(`[data-testid="${id}"]`);
    const row = state?.firstElementChild;
    row?.setAttribute("data-testid", prefix);
    const [upload, remove] = Array.from(row?.querySelectorAll("button") ?? []);
    upload?.setAttribute("data-testid", `${prefix}-upload`);
    remove?.setAttribute("data-testid", `${prefix}-remove`);
    row?.querySelector("img")?.parentElement?.setAttribute("data-testid", `${prefix}-preview`);
    state?.querySelector('[role="alert"]')?.setAttribute("data-testid", `${prefix}-error`);
  }
}

function State({ state: { id, width, direction, props } }: { state: MachineProviderLogoControlState }) {
  const [image, setImage] = useState({ preview: props.preview, exists: props.exists });
  const save = async (file?: File) => {
    setImage(file ? { preview: machineProviderLogoPreview, exists: true } : { preview: null, exists: false });
  };
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div data-testid={id}>
        <MachineProviderLogoControl {...props} {...image} save={save} />
      </div>
    </div>
  );
}

export function MachineProviderLogoControlFixture() {
  const requested = new URLSearchParams(location.search).get("state");
  const states = requested
    ? machineProviderLogoControlStates.filter(({ id }) => id === requested)
    : machineProviderLogoControlStates;

  return (
    <I18nContext.Provider value={i18n}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => <State key={state.id} state={state} />)}
      </div>
    </I18nContext.Provider>
  );
}
