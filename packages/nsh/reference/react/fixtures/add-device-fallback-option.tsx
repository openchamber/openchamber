import { useLayoutEffect, useRef, useState } from "react";

import { AddDeviceFallbackOption } from "@/components/sections/remote-instances/AddDeviceFallbackOption";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import {
  addDeviceFallbackOptionFixtureLocale,
  addDeviceFallbackOptionStates,
} from "../../../src/ui/add-device-fallback-option.states";
import type { AddDeviceFallbackOptionState } from "../../../src/ui/add-device-fallback-option.states";

function OptionFrame({ state: { id, width, direction, props } }: { state: AddDeviceFallbackOptionState }) {
  const [checked, setChecked] = useState(props.checked);
  const [hasLanUrl, setHasLanUrl] = useState(props.hasLanUrl);
  const lifecycle = new URLSearchParams(location.search).get("case") === "add-device-fallback-option-change-availability";
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const row = frame.current?.querySelector("label");
    const box = row?.querySelector('[role="checkbox"]');
    row?.setAttribute("data-testid", id);
    row?.querySelector(":scope > span.typography-meta")?.setAttribute("data-testid", `${id}-label`);
    box?.setAttribute("data-testid", `${id}-checkbox`);
    const mark = box?.querySelector("svg");
    if (checked) mark?.setAttribute("data-testid", `${id}-checkbox-mark`);
    else mark?.removeAttribute("data-testid");
    frame.current?.querySelector("p")?.setAttribute("data-testid", `${id}-hint`);
  }, [checked, hasLanUrl, id]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} className="flex flex-col gap-1" style={{ width }}>
      <AddDeviceFallbackOption {...props} hasLanUrl={hasLanUrl} checked={checked} onChange={setChecked} />
      {lifecycle ? <Button data-testid={`${id}-toggle-lan`} size="xs" onClick={() => setHasLanUrl(!hasLanUrl)}>Toggle LAN address</Button> : null}
    </div>
  );
}

export function AddDeviceFallbackOptionFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: addDeviceFallbackOptionFixtureLocale, dictionary: dict });
    return () => useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
  }, []);
  if (locale !== addDeviceFallbackOptionFixtureLocale) return null;
  const lifecycle = new URLSearchParams(location.search).get("case") === "add-device-fallback-option-change-availability";

  return (
    <I18nProvider>
      <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
        {addDeviceFallbackOptionStates.filter(({ id }) => !lifecycle || id === "add-device-fallback-option-relay-only").map((state) => <OptionFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
