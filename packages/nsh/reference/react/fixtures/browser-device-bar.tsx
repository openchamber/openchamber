import { useLayoutEffect, useRef, useState } from "react";

import { BrowserDeviceBar } from "@/components/browser/BrowserDeviceBar";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { browserDeviceBarStates, deviceBarLocale, deviceBarPresetIds } from "../../../src/ui/browser-device-bar.states";
import { PortalsInFixture } from "./portals";

function DeviceBarFrame({ state }: { state: (typeof browserDeviceBarStates)[number] }) {
  const { id, width, direction, props: { presetDefaultOpen, ...props } } = state;
  const [viewport, setViewport] = useState(props.viewport);
  const [colorScheme, setColorScheme] = useState(props.colorScheme);
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const row = frame.current?.firstElementChild;
    const trigger = row?.querySelector<HTMLButtonElement>('[role="combobox"]');
    const [widthInput, heightInput] = row?.querySelectorAll('input[inputmode="numeric"]') ?? [];
    const group = row?.querySelector('[role="group"]');
    const rotate = row?.querySelector("button:not([role]):not([aria-pressed])");
    if (!row || !trigger || !group) return;

    row.setAttribute("data-testid", id);
    trigger.setAttribute("data-testid", `${id}-preset`);
    widthInput?.parentElement?.setAttribute("data-testid", `${id}-dimensions`);
    widthInput?.setAttribute("data-testid", `${id}-width`);
    heightInput?.setAttribute("data-testid", `${id}-height`);
    rotate?.setAttribute("data-testid", `${id}-rotate`);
    group.setAttribute("data-testid", `${id}-schemes`);
    const schemes = [...group.querySelectorAll("button")];
    const schemeIds = ["system", "light", "dark"];
    schemes.forEach((button, index) => {
      button.setAttribute("data-testid", `${id}-${schemeIds[index]}`);
    });

    const tagOverlays = () => {
      const listId = trigger.getAttribute("aria-controls");
      const list = listId ? document.getElementById(listId) : null;
      list?.closest('[data-slot="select-content"]')?.querySelectorAll('[data-slot="select-item"]').forEach((item, index) => {
        item.setAttribute("data-testid", `${id}-preset-item-${deviceBarPresetIds[index]}`);
      });
      schemes.forEach((button, index) => {
        const description = button.closest("[aria-describedby]")?.getAttribute("aria-describedby");
        const tooltip = description ? document.getElementById(description) : null;
        tooltip?.closest('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${id}-${schemeIds[index]}-tooltip`);
      });
    };

    const observer = new MutationObserver(tagOverlays);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-controls", "aria-describedby"],
    });
    tagOverlays();

    if (presetDefaultOpen) trigger.click();
    return () => observer.disconnect();
  }, [id, presetDefaultOpen]);

  useLayoutEffect(() => {
    const row = frame.current?.firstElementChild;
    row?.querySelector(':scope > span.shrink-0')?.setAttribute("data-testid", `${id}-scale`);
  }, [id, viewport]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <BrowserDeviceBar {...props} viewport={viewport} colorScheme={colorScheme} onViewportChange={setViewport} onColorSchemeChange={setColorScheme} />
    </div>
  );
}

export function BrowserDeviceBarFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: deviceBarLocale, dictionary: dict });
    setReady(true);
  }, []);
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 pb-[310px] text-foreground">
        <PortalsInFixture />
        {ready ? browserDeviceBarStates.map((state) => <DeviceBarFrame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
