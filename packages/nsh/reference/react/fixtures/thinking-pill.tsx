import { useLayoutEffect, useRef, useState } from "react";

import { ThinkingPill } from "@/components/session/ThinkingPill";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { THINKING_PILL_LOCALE, thinkingPillMobileStates, thinkingPillStates } from "../../../src/ui/thinking-pill.states";
import type { ThinkingPillState } from "../../../src/ui/thinking-pill.states";

function StateRow({ state }: { state: ThinkingPillState }) {
  const frame = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(state.props.value);
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const trigger = root.querySelector<HTMLElement>('[data-slot="dropdown-menu-trigger"]') ?? root.firstElementChild;
    if (!(trigger instanceof HTMLElement)) return;
    trigger.setAttribute("data-testid", state.id);
    if (state.props.disabled) return;

    const tagItems = () => {
      const popupId = trigger.getAttribute("aria-controls");
      const popup = popupId ? document.getElementById(popupId) : null;
      popup?.querySelectorAll('[data-slot="dropdown-menu-item"]').forEach((item, index) => {
        item.setAttribute("data-testid", `${state.id}-${index === 0 ? "default" : `option-${index - 1}`}`);
      });
    };
    const observer = new MutationObserver(tagItems);
    observer.observe(trigger, { attributes: true, attributeFilter: ["aria-controls"] });
    observer.observe(document.body, { childList: true, subtree: true });
    tagItems();

    if (state.initiallyOpen) {
      trigger.focus();
      trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 }));
    }
    return () => observer.disconnect();
  }, [state]);

  return (
    <div ref={frame} data-testid={`${state.id}-frame`} dir={state.direction ?? "ltr"} style={{ width: state.width }}>
      <ThinkingPill value={value} options={state.props.options} disabled={state.props.disabled} onChange={setValue} />
    </div>
  );
}

function Matrix({ states }: { states: readonly ThinkingPillState[] }) {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 150px" }}>
        {states.map((state) => <StateRow key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}

export function ThinkingPillFixture() {
  useI18nStore.setState({ locale: THINKING_PILL_LOCALE, dictionary: dict });
  return <Matrix states={thinkingPillStates} />;
}

export function ThinkingPillMobileFixture() {
  window.__OPENCHAMBER_SURFACE__ = "mobile";
  useI18nStore.setState({ locale: THINKING_PILL_LOCALE, dictionary: dict });
  return <Matrix states={thinkingPillMobileStates} />;
}
