import { OpenCode } from "@opencode/client";
import * as React from "react";

import { ChatColumnActionsContext } from "@/components/chat/chatColumnSession";
import { PromptNavigatorRail } from "@/components/chat/components/PromptNavigatorRail";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import {
  prependPromptNavigatorHistory,
  promptNavigatorRailParts,
  promptNavigatorRailRows,
  promptNavigatorRailSessionId,
  promptNavigatorRailStates,
  promptNavigatorTurnId,
} from "../../../src/ui/prompt-navigator-rail.states";
import type { PromptNavigatorRailFrame } from "../../../src/ui/prompt-navigator-rail.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "http://prompt-navigator.test",
  fetch: () => new Promise<Response>(() => undefined),
});

const noop = () => undefined;

function RailFrame({ state, keyboard }: { state: PromptNavigatorRailFrame; keyboard: boolean }) {
  const frame = React.useRef<HTMLDivElement>(null);
  const [turns, setTurns] = React.useState(state.turns);
  React.useLayoutEffect(() => {
    if (keyboard) useUIStore.getState().setPromptNavigatorPanelOpen(true);
    else if (state.open === "pointer") frame.current?.querySelector<HTMLButtonElement>("nav > button")?.click();
  }, [keyboard, state]);
  return (
    <div
      ref={frame}
      dir={state.direction}
      data-testid={`${state.id}-frame`}
      style={{ position: "relative", width: state.width, height: state.height, flexShrink: 0 }}
    >
      <ChatColumnActionsContext.Provider value={{ pinned: !keyboard, openSession: noop, openTimelineDialog: noop, focusInput: noop }}>
        <PromptNavigatorRail
          sessionId={promptNavigatorRailSessionId}
          turnIds={turns.map((turn) => promptNavigatorTurnId(state, turn))}
          previewsByTurnId={promptNavigatorRailParts(state, turns)}
          activeTurnId={state.active ? promptNavigatorTurnId(state, state.active) : null}
          canLoadEarlier={state.history !== undefined}
          isLoadingOlder={state.history === "loading"}
          onSelectTurn={noop}
          onLoadEarlier={() => { if (state.turns.length > 20) setTurns(prependPromptNavigatorHistory); }}
        />
      </ChatColumnActionsContext.Provider>
    </div>
  );
}

function tagRail(root: HTMLElement) {
  for (const { id } of promptNavigatorRailStates) {
    const nav = root.querySelector(`[data-testid="${id}-frame"] nav`);
    if (!nav) continue;
    nav.setAttribute("data-testid", id);
    const indicator = nav.querySelector(":scope > button");
    if (indicator) {
      indicator.setAttribute("data-testid", `${id}-indicator`);
      Array.from(indicator.children).forEach((tick, index) => tick.setAttribute("data-testid", `${id}-tick-${index}`));
      continue;
    }
    const panel = nav.firstElementChild;
    panel?.setAttribute("data-testid", `${id}-panel`);
    panel?.querySelector("input")?.setAttribute("data-testid", `${id}-search`);
    panel?.querySelector("button")?.setAttribute("data-testid", `${id}-load`);
    const list = panel?.querySelector('[role="listbox"]');
    list?.parentElement?.setAttribute("data-testid", `${id}-list`);
    list?.querySelector('[role="presentation"]')?.setAttribute("data-testid", `${id}-empty-search`);
    for (const row of list?.querySelectorAll('[role="option"]') ?? []) {
      row.setAttribute("data-testid", `${id}-row-${row.id.slice("prompt-navigator-row-".length)}`);
    }
  }
}

export function PromptNavigatorRailFixture() {
  const params = new URLSearchParams(location.search);
  const state = promptNavigatorRailStates.find(({ id }) => id === params.get("railState"));
  const keyboard = params.get("keyboard") === "true";
  return (
    <I18nProvider>
      <SyncProvider sdk={sdk} directory="/fixture">
        <div className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground">
          {state ? <RailFrame state={state} keyboard={keyboard} /> : promptNavigatorRailRows.map((row) => (
            <div className="flex items-start gap-3" key={row[0].id}>
              {row.map((frame) => <RailFrame key={frame.id} state={frame} keyboard={false} />)}
            </div>
          ))}
          <Tagger apply={tagRail} />
        </div>
      </SyncProvider>
    </I18nProvider>
  );
}
