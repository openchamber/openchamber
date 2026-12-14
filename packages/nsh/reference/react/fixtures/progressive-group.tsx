import { StaticToolRow } from "@/components/chat/message/parts/ProgressiveGroup";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { progressiveActivity, progressiveGroupStates } from "../../../src/ui/progressive-group.states";
import { Tag } from "./tag";

export function ProgressiveGroupFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {progressiveGroupStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <StaticToolRow
                  toolName={state.toolName}
                  activities={state.activities.map((spec) => progressiveActivity(state.toolName, spec))}
                  animateTailText={false}
                />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
