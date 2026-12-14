import { LeadTrackRow } from "@/components/chat/column/LeadTrackRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { LEAD_TRACK_NOW, leadTrackRowStates } from "../../../src/ui/lead-track-row.states";
import { Tag, Tagger } from "./tag";

const tagButtons = (root: HTMLElement) => {
  for (const { id } of leadTrackRowStates) {
    root.querySelector(`[data-testid="${id}"] > button`)?.setAttribute("data-testid", `${id}-open`);
  }
};

export function LeadTrackRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagButtons} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {leadTrackRowStates.map(({ id, width, direction, track, child }) => (
            <ul key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, listStyle: "none", margin: 0, padding: 0 }}>
              <Tag id={id}>
                <LeadTrackRow track={track} child={child} now={LEAD_TRACK_NOW} onOpen={() => undefined} />
              </Tag>
            </ul>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
