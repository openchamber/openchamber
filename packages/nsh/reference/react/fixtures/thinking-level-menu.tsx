import { useLayoutEffect, useRef, useState } from "react";

import { formatEffortLabel } from "@/components/chat/mobileControlsUtils";
import { ThinkingLevelMenu } from "@/components/model-picker/ThinkingLevelMenu";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import {
  THINKING_LEVEL_MENU_FRAME_STYLE,
  THINKING_LEVEL_MENU_OVERVIEW_OPEN,
  THINKING_LEVEL_MENU_TRIGGER_CLASS,
  thinkingLevelMenuStates,
} from "../../../src/ui/thinking-level-menu.states";
import type { ThinkingLevelMenuState } from "../../../src/ui/thinking-level-menu.states";

function MenuFrame({ state, defaultOpen }: { state: ThinkingLevelMenuState; defaultOpen: boolean }) {
  const { id, width, direction, disabled, tooltip, props } = state;
  const [value, setValue] = useState(props.value);
  const triggerRef = useRef<HTMLElement | null>(null);
  const { t } = useI18n();
  const label = value ? formatEffortLabel(value) : t("chat.modelControls.default");
  const triggerClass = `${THINKING_LEVEL_MENU_TRIGGER_CLASS} text-foreground ${disabled ? "opacity-60" : "hover:bg-interactive-hover/50"}`;
  const triggerLabel = `${t("chat.modelControls.thinking")}: ${label}`;
  const bindTrigger = (node: HTMLElement | null) => {
    triggerRef.current = node;
  };

  useLayoutEffect(() => {
    if (defaultOpen) triggerRef.current?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  }, [defaultOpen]);

  return (
    <div data-testid={`${id}-frame`} dir={direction} className="flex flex-col items-start" style={{ width }}>
      <ThinkingLevelMenu
        {...props}
        value={value}
        onSelect={setValue}
        tooltip={tooltip && t("chat.modelControls.inheritedVariantTooltip", { variant: label })}
        trigger={props.triggerIsButton === false
          ? <div ref={bindTrigger} data-testid={id} aria-label={triggerLabel} className={triggerClass}>{label}</div>
          : <button ref={bindTrigger} data-testid={id} aria-label={triggerLabel} type="button" disabled={disabled} className={triggerClass}>{label}</button>}
      />
    </div>
  );
}

function tagOverlays(states: readonly ThinkingLevelMenuState[]) {
  const root = document.getElementById("fixture");
  if (!root) return;

  const adopt = (element: Element, id: string) => {
    element.setAttribute("data-testid", id);
    if (root.contains(element)) return;
    let portal = element;
    while (portal.parentElement && portal.parentElement !== document.body) portal = portal.parentElement;
    if (portal.parentElement === document.body) root.append(portal);
  };

  const tag = () => {
    for (const { id } of states) {
      const trigger = root.querySelector(`[data-testid="${id}"]`);
      const controlled = trigger?.getAttribute("aria-controls");
      const described = trigger?.getAttribute("aria-describedby");
      const popup = controlled && document.getElementById(controlled);
      const tooltip = described && document.getElementById(described);
      if (tooltip) adopt(tooltip, `${id}-tooltip`);
      if (!popup) continue;
      adopt(popup, `${id}-popup`);
      popup.querySelector('[data-slot="dropdown-menu-label"]')?.setAttribute("data-testid", `${id}-heading`);
      popup.querySelector(":scope > .border-edge-muted")?.setAttribute("data-testid", `${id}-hints`);
      popup.querySelectorAll('[data-slot="dropdown-menu-item"]').forEach((item, index) => {
        item.setAttribute("data-testid", `${id}-option-${index}`);
        item.querySelector("svg")?.setAttribute("data-testid", `${id}-check-${index}`);
      });
    }
  };

  const observer = new MutationObserver(tag);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "aria-describedby"] });
  tag();
  return () => observer.disconnect();
}

export function ThinkingLevelMenuFixture() {
  const [selected] = useState(() => {
    const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
    return thinkingLevelMenuStates.find(({ id }) => id === state);
  });
  const [states] = useState(() => selected ? [selected] : thinkingLevelMenuStates);

  useLayoutEffect(() => {
    if (selected?.locale === "ar") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    return tagOverlays(states);
  }, [selected, states]);

  return (
    <I18nProvider>
      <div className="flex flex-col items-start" style={THINKING_LEVEL_MENU_FRAME_STYLE}>
        {states.map((state) => (
          <MenuFrame key={state.id} state={state} defaultOpen={selected ? state.defaultOpen === true : state.id === THINKING_LEVEL_MENU_OVERVIEW_OPEN} />
        ))}
      </div>
    </I18nProvider>
  );
}
