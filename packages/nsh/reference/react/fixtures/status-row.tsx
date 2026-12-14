import { StatusRow } from "@/components/chat/StatusRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { statusRowStates } from "../../../src/ui/status-row.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of statusRowStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const row = frame?.firstElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    const pill = row.firstElementChild;
    pill?.setAttribute("data-testid", `${state.id}-pill`);
    if (state.background) pill?.lastElementChild?.setAttribute("data-testid", `${state.id}-background`);
    pill?.querySelector(":scope > .overflow-x-clip")?.firstElementChild?.setAttribute("data-testid", `${state.id}-placeholder`);
  }
}

export function StatusRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {statusRowStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <StatusRow
                isWorking={state.isWorking}
                status={state.status}
                isGenericStatus={state.isGenericStatus}
                isWaitingForPermission={state.isWaitingForPermission}
                abortActive={state.abortActive}
                retryInfo={state.retryInfo}
                agentName="build"
                modelName="Claude Sonnet"
                providerId="anthropic"
                onBackground={state.background ? noop : undefined}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
