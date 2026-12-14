import { useLayoutEffect } from "react";
import { Popover } from "@base-ui/react/popover";

import { Icon } from "@/components/icon/Icon";
import { RowMarkTooltip } from "@/components/session/sidebar/sessions/RowMarkTooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { rowMarkTooltipState } from "../../../src/ui/row-mark-tooltip.states";
import type { RowMarkTooltipState } from "../../../src/ui/row-mark-tooltip.states";
import { Tagger } from "./tag";

function selectedState() {
  const params = new URLSearchParams(location.search);
  return rowMarkTooltipState(location.hash.slice(1) || params.get("state") || undefined);
}

function Frame({ state }: { state: RowMarkTooltipState }) {
  const { t } = useI18n();
  const label = t(state.labelKey);
  return (
    <div
      data-testid={`${state.id}-frame`}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", width: state.width, paddingTop: 48, paddingBottom: 16, paddingInline: 16 }}
    >
      <RowMarkTooltip label={label}>
        <span data-testid={state.id} role="img" aria-label={label} className={`inline-flex flex-shrink-0 items-center ${state.tone}`}>
          <Icon name={state.icon} className="h-3 w-3" data-testid={`${state.id}-icon`} />
        </span>
      </RowMarkTooltip>
    </div>
  );
}

export function RowMarkTooltipFixture() {
  const state = selectedState();
  const locale = useI18nStore((value) => value.locale);

  useLayoutEffect(() => {
    const previousLocale = useI18nStore.getState().locale;
    void useI18nStore.getState().setLocale(state.locale);
    return () => {
      void useI18nStore.getState().setLocale(previousLocale);
    };
  }, [state.locale]);

  const tagPopup = (root: HTMLElement) => {
    root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${state.id}-popup`);
  };

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagPopup} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div dir={state.direction} style={{ display: "flex", alignItems: "flex-start" }}>
              {locale === state.locale ? <Frame state={state} /> : null}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
