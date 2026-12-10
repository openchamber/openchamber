import { useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { Icon } from "@/components/icon/Icon";
import { RowMarkTooltip } from "@/components/session/sidebar/sessions/RowMarkTooltip";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { sidebarRowMarkTooltipFixture as fixture } from "../../../src/ui/sidebar-row-mark-tooltip.states";
import { Tagger } from "./tag";

function tagPopup(root: HTMLElement) {
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", fixture.popupId);
}

function RowMark() {
  const { t } = useI18n();
  const [labelChanged, setLabelChanged] = useState(false);
  const [activations, setActivations] = useState(0);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: fixture.gap, paddingBlock: fixture.paddingBlock, paddingInline: fixture.paddingInline }}>
      <RowMarkTooltip label={t(labelChanged ? fixture.changedLabelKey : fixture.labelKey)}>
        <button
          type="button"
          data-testid={fixture.triggerId}
          data-activation-count={activations}
          className="relative inline-flex flex-shrink-0 cursor-pointer items-center rounded text-status-warning before:absolute before:-inset-1 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ minHeight: 0, minWidth: 0 }}
          aria-label={t(fixture.labelKey)}
          onKeyDown={(event) => {
            if (event.key === fixture.changeLabelKey) {
              event.preventDefault();
              setLabelChanged(true);
            }
          }}
          onClick={() => setActivations((count) => count + 1)}
        >
          <Icon name="shield" className="h-3 w-3" data-testid={fixture.iconId} />
        </button>
      </RowMarkTooltip>
      <Button variant="ghost" size="xs" data-testid={fixture.nextFocusId}>{t("gitView.common.done")}</Button>
    </div>
  );
}

export function SidebarRowMarkTooltipFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagPopup} />
        <Popover.Root>
          {/* Nested Base UI portals stay inside the capture crop and unmount from their original container. */}
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <RowMark />
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}

// Capture interaction state in the frozen React reference.
