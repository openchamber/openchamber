import { PrWatchedBody, WaitListedBody, WaitStartedBody } from "@/components/chat/message/parts/WaitToolOutput";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { waitToolOutputStates } from "../../../src/ui/wait-tool-output.states";

export function WaitToolOutputFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {waitToolOutputStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} className="flex min-w-0 flex-col gap-1.5">
                {state.body === "watched" ? (
                  <PrWatchedBody data={state.data} />
                ) : state.body === "started" ? (
                  <WaitStartedBody data={state.data} />
                ) : (
                  <WaitListedBody data={state.data} />
                )}
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
