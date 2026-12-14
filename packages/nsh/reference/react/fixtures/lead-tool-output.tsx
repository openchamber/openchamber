import { LeadToolOutput } from "@/components/chat/message/parts/LeadToolOutput";
import { I18nProvider } from "@/lib/i18n";

import { leadToolOutputStates } from "../../../src/ui/lead-tool-output.states";

export function LeadToolOutputFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {leadToolOutputStates.map(({ id, width, direction, envelope, input, isMobile }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} className="min-w-0 space-y-1.5">
              <LeadToolOutput
                envelope={envelope}
                input={input}
                directory="/work/openchamber"
                isMobile={isMobile}
                rawToggle={<span data-testid={`${id}-raw`} className="typography-meta text-muted-foreground">Raw</span>}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
