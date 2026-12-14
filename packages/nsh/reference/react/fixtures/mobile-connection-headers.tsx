import { useLayoutEffect, useState } from "react";

import { MobileConnectionHeaders } from "@/apps/MobileConnectionHeaders";
import type { MobileHeaderDraft } from "@/apps/mobileRequestHeaders";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { mobileConnectionHeadersSelectedStates } from "../../../src/ui/mobile-connection-headers.states";
import type { MobileConnectionHeadersState } from "../../../src/ui/mobile-connection-headers.states";
import { Tagger } from "./tag";

function selectedStates() {
  const params = new URLSearchParams(location.search);
  return mobileConnectionHeadersSelectedStates(location.hash.slice(1) || params.get("state") || undefined);
}

const tagFrames = (states: readonly MobileConnectionHeadersState[]) => (root: HTMLElement) => {
  for (const { id } of states) {
    const fieldset = root.querySelector(`[data-testid="${id}-frame"]`)?.querySelector("fieldset");
    if (!fieldset) continue;
    fieldset.setAttribute("data-testid", id);
    fieldset.querySelector(":scope > legend")?.setAttribute("data-testid", `${id}-title`);
    fieldset.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-hint`);
    fieldset.querySelectorAll(":scope > div").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-header-${index}`);
      const [name, value] = row.querySelectorAll("input");
      name?.setAttribute("data-testid", `${id}-name-${index}`);
      value?.setAttribute("data-testid", `${id}-value-${index}`);
      row.querySelector("button")?.setAttribute("data-testid", `${id}-remove-${index}`);
    });
    fieldset.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-add`);
  }
};

function HeadersFrame({ state }: { state: MobileConnectionHeadersState }) {
  const [value, setValue] = useState<MobileHeaderDraft[]>(state.props.value);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <MobileConnectionHeaders value={value} onChange={setValue} disabled={state.props.disabled} />
    </div>
  );
}

export function MobileConnectionHeadersFixture() {
  const [states] = useState(selectedStates);
  const wanted = states[0]?.locale ?? "en";
  const current = useI18nStore((value) => value.locale);
  const [apply] = useState(() => tagFrames(states));
  useLayoutEffect(() => {
    const previous = useI18nStore.getState().locale;
    void useI18nStore.getState().setLocale(wanted);
    return () => {
      void useI18nStore.getState().setLocale(previous);
    };
  }, [wanted]);
  return (
    <I18nProvider>
      <Tagger apply={apply} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {current === wanted ? states.map((state) => <HeadersFrame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
