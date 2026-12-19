import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { ModelEffortMenu } from "@/components/multirun/ModelEffortMenu";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { useConfigStore } from "@/stores/useConfigStore";
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";

import { effortMenuFixtureStates, effortMenuProviders } from "../../../src/ui/model-effort-menu.states";

type EffortState = ReturnType<typeof effortMenuFixtureStates>[number];

const readState = () => location.hash.slice(1) || new URLSearchParams(location.search).get("state") || undefined;

function EffortFrame({ id, width, direction, props }: EffortState) {
  const frame = useRef<HTMLDivElement>(null);
  const [variant, setVariant] = useState(props.variant);
  const { defaultOpen, ...menuProps } = props;

  useLayoutEffect(() => {
    const trigger = frame.current?.querySelector("button");
    if (!trigger) return;
    trigger.dataset.testid = id;
    const tag = () => {
      const controls = trigger.getAttribute("aria-controls");
      const popup = controls ? document.getElementById(controls) : null;
      popup?.querySelectorAll('[role="menuitem"]').forEach((item, index) => {
        item.setAttribute("data-testid", `${id}-option-${index}`);
        item.querySelector("svg")?.setAttribute("data-testid", `${id}-check-${index}`);
      });
      if (props.tooltip) {
        for (const tooltip of document.querySelectorAll('[data-slot="tooltip-content"]')) {
          if (tooltip.textContent === props.tooltip) tooltip.setAttribute("data-testid", `${id}-tooltip`);
        }
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    if (defaultOpen) {
      trigger.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, pointerType: "mouse", buttons: 1, width: 1, height: 1, pressure: 0.5, detail: 1,
      }));
      trigger.dispatchEvent(new MouseEvent("mousedown", {
        bubbles: true, cancelable: true, button: 0, buttons: 1, detail: 1,
      }));
    }
    tag();
    return () => observer.disconnect();
  }, [defaultOpen, id, props.tooltip]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width }}>
      <DirectionProvider direction={direction}>
        <ModelEffortMenu {...menuProps} variant={variant} onChange={setVariant} />
      </DirectionProvider>
    </div>
  );
}

export function ModelEffortMenuFixture() {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState(readState);
  const states = effortMenuFixtureStates(state);
  const language = states.length === 1 ? states[0]?.locale : undefined;
  useLayoutEffect(() => {
    const { providers, directoryScoped } = useConfigStore.getState();
    const catalog = createEmptyDirectoryScopedConfig(effortMenuProviders, []);
    useConfigStore.setState({
      providers: effortMenuProviders,
      directoryScoped: { ...directoryScoped, "/": { ...catalog, providersLoaded: true } },
    });
    setReady(true);
    const selectState = () => setState(readState());
    window.addEventListener("hashchange", selectState);
    return () => {
      window.removeEventListener("hashchange", selectState);
      useConfigStore.setState({ providers, directoryScoped });
    };
  }, []);
  useLayoutEffect(() => {
    if (language !== "ar") return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: language, dictionary: ar });
    return () => useI18nStore.setState({ locale, dictionary });
  }, [language]);
  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 144px" }}>
        {ready ? states.map((entry) => <EffortFrame key={entry.id} {...entry} />) : null}
      </div>
    </I18nProvider>
  );
}
