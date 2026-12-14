import { SessionRowPrBadge } from "@/components/session/sidebar/sessions/SessionRowPrBadge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sessionRowPrBadgeStates } from "../../../src/ui/session-row-pr-badge.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of sessionRowPrBadgeStates) {
    root.querySelector(`[data-testid="${id}"] [data-ref-more]`)?.setAttribute("data-testid", `${id}-more`);
  }
  const tooltip = root.querySelector('[data-slot="tooltip-content"]');
  const owner = sessionRowPrBadgeStates.find(({ id }) => root.querySelector(`[data-testid="${id}"]`)?.getAttribute("data-state")?.endsWith("open"));
  if (tooltip && owner) tooltip.setAttribute("data-testid", `${owner.id}-tooltip`);
}

export function SessionRowPrBadgeFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sessionRowPrBadgeStates.map(({ id, width, direction, refLines, moreRefCount, isOneLineTimelineRow }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex" }}>
              <Tag id={id}>
                <SessionRowPrBadge
                  primaryRef={refLines[0]}
                  refLines={refLines}
                  moreRefCount={moreRefCount}
                  isOneLineTimelineRow={isOneLineTimelineRow}
                  trackerDirectory="/repo"
                />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
