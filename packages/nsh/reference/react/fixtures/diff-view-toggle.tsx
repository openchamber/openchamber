import { useLayoutEffect, useState } from "react";

import { DiffViewToggle } from "@/components/chat/message/DiffViewToggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { dict } from "@/lib/i18n/messages/pt-BR";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALES, LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";
import { formatMessage } from "@/lib/i18n/store";

import { diffViewToggleLocale, diffViewToggleStates } from "../../../src/ui/diff-view-toggle.states";
import type { DiffViewToggleState } from "../../../src/ui/diff-view-toggle.states";

const i18n: I18nContextValue = {
  locale: diffViewToggleLocale,
  direction: "ltr",
  locales: LOCALES,
  setLocale: () => undefined,
  label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(dict, key, params),
};

function ToggleFrame({ id, width, direction, props }: DiffViewToggleState) {
  const [mode, setMode] = useState(props.mode);
  return (
    <div
      ref={(frame) => {
        frame?.querySelector("button")?.setAttribute("data-testid", id);
        frame?.querySelector("[data-slot='tooltip-trigger']")?.setAttribute("data-testid", `${id}-trigger`);
      }}
      data-testid={`${id}-frame`}
      dir={direction}
      style={{ width, display: "flex", alignItems: "flex-start" }}
    >
      <DiffViewToggle {...props} mode={mode} onModeChange={setMode} />
    </div>
  );
}

export function DiffViewToggleFixture() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tagTooltip = () => {
      const trigger = root.querySelector('[data-slot="tooltip-trigger"][data-popup-open]');
      const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
      const id = trigger?.getAttribute("data-testid")?.replace(/-trigger$/, "");
      if (!id || !popup) return;

      popup.setAttribute("data-testid", `${id}-tooltip`);
      const portal = popup.closest("body > :not(#fixture)");
      if (portal) root.append(portal);
    };
    const observer = new MutationObserver(tagTooltip);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tagTooltip();
    return () => observer.disconnect();
  }, []);

  return (
    <I18nContext.Provider value={i18n}>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 40, padding: "48px 112px" }}>
          {diffViewToggleStates.map((state) => <ToggleFrame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nContext.Provider>
  );
}
