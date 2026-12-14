import { SharedPageChip } from "@/components/chat/sharePages/received/SharedPageChip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sharedPageChipStates } from "../../../src/ui/shared-page-chip.states";
import { Tag } from "./tag";

const noop = () => undefined;

export function SharedPageChipFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sharedPageChipStates.filter((state) => state.reactShows).map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <SharedPageChip reference={state.reference} onChange={noop} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
