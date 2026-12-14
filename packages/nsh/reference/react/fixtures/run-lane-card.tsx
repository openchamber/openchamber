import { RunLaneCard } from "@/components/multirun/RunLaneCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { runLaneCardStates } from "../../../src/ui/run-lane-card.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagCards(root: HTMLElement) {
  for (const state of runLaneCardStates) {
    const card = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!card) continue;
    card.setAttribute("data-testid", state.id);
    card.children[1]?.setAttribute("data-testid", `${state.id}-body`);
    card.children[2]?.setAttribute("data-testid", `${state.id}-meta`);
    const actions = card.children[3];
    actions?.setAttribute("data-testid", `${state.id}-actions`);
    actions?.querySelector("button")?.setAttribute("data-testid", `${state.id}-open-chat`);
  }
}

export function RunLaneCardFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagCards} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {runLaneCardStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", flexDirection: "column" }}>
              <RunLaneCard
                session={state.session}
                providerID="anthropic"
                modelLabel={state.modelLabel}
                variantLabel={state.variantLabel}
                isFusion={state.isFusion}
                busy={state.busy}
                status={state.status}
                unread={state.unread}
                summary={state.summary}
                fuseSource={state.fuseSource}
                hasWorktree={state.hasWorktree}
                onToggleFuseSource={noop}
                onKeep={state.keep ? noop : undefined}
                onDetach={noop}
                onArchive={noop}
                actionsDisabled={false}
                onOpenChat={noop}
                onOpenDiff={noop}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
