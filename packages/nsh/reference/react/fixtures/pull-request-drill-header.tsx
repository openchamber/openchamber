import { PullRequestDrillHeader } from "@/components/views/git/PullRequestDrillHeader";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { pullRequestDrillHeaderStates } from "../../../src/ui/pull-request-drill-header.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of pullRequestDrillHeaderStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const header = frame?.firstElementChild;
    if (!header) continue;
    header.setAttribute("data-testid", state.id);
    const buttons = header.querySelectorAll("button");
    buttons[buttons.length - 1]?.setAttribute("data-testid", `${state.id}-refresh`);
  }
}

export function PullRequestDrillHeaderFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pullRequestDrillHeaderStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <PullRequestDrillHeader
                source={state.source}
                entry={state.entry}
                reference={state.reference}
                term={state.term}
                refreshing={state.refreshing}
                focusOnMount={false}
                onFocused={noop}
                onBack={noop}
                onRefresh={noop}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
