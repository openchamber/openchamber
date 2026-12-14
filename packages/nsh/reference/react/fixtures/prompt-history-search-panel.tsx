import { useLayoutEffect, useRef, useState } from "react";

import { PromptHistorySearchPanel } from "@/components/chat/composer/ui/PromptHistorySearchPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { AttachedFile } from "@/stores/types/sessionTypes";

import {
  PROMPT_HISTORY,
  PROMPT_HISTORY_FRAME,
  PROMPT_HISTORY_LIVE_ID,
  PROMPT_HISTORY_REPLACEMENT,
  promptHistorySearchPanelStates,
} from "../../../src/ui/prompt-history-search-panel.states";
import type { PromptHistoryEntry, PromptHistorySearchPanelState } from "../../../src/ui/prompt-history-search-panel.states";

const attached = (name: string): AttachedFile => ({ id: name, file: new File([], name), dataUrl: "", mimeType: "text/plain", filename: name, size: 0, source: "local" });
const toHistory = (history: readonly PromptHistoryEntry[]) => history.map((entry) => ({ text: entry.text, attachments: entry.attachments.map(attached) }));
const ALL_IDS = [...promptHistorySearchPanelStates.map((state) => state.id), PROMPT_HISTORY_LIVE_ID];

function tag(root: HTMLElement) {
  for (const id of ALL_IDS) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const panel = frame?.querySelector("[data-prompt-history-search]");
    if (!frame || !panel) continue;
    panel.setAttribute("data-testid", id);
    const parts: [string, string][] = [
      [".oc-glass-popover", "panel"],
      ["[data-prompt-history-search-input]", "input"],
      ["[data-prompt-history-search-close]", "close"],
      ["[data-prompt-history-search-empty]", "empty"],
      ["[data-prompt-history-search-no-matches]", "no-matches"],
      ["[data-prompt-history-search-list]", "list"],
      ["[data-prompt-history-search-hint]", "hint"],
    ];
    for (const [selector, name] of parts) panel.querySelector(selector)?.setAttribute("data-testid", `${id}-${name}`);
    panel.querySelectorAll("[data-prompt-history-search-row]").forEach((row, index) => row.setAttribute("data-testid", `${id}-row-${index}`));
  }
}

function Frame({ state, olderRequest = 0 }: { state: PromptHistorySearchPanelState; olderRequest?: number }) {
  const panel = (
    <div style={{ position: "relative", height: 0 }}>
      <PromptHistorySearchPanel history={toHistory(state.history)} initialQuery={state.initialQuery} olderRequest={olderRequest} onPick={() => undefined} onClose={() => undefined} />
    </div>
  );
  const style = { width: PROMPT_HISTORY_FRAME.width, height: state.anchorClearance ?? PROMPT_HISTORY_FRAME.height, display: "flex", flexDirection: "column" as const, justifyContent: "flex-end" };
  return state.anchorClearance === undefined
    ? <div dir={state.direction} data-testid={`${state.id}-frame`} style={style}>{panel}</div>
    : <main dir={state.direction} data-testid={`${state.id}-frame`} style={style}>{panel}</main>;
}

function Live() {
  const [olderRequest, setOlderRequest] = useState(0);
  const [replaced, setReplaced] = useState(false);
  const state: PromptHistorySearchPanelState = { id: PROMPT_HISTORY_LIVE_ID, direction: "ltr", history: replaced ? PROMPT_HISTORY_REPLACEMENT : PROMPT_HISTORY, initialQuery: "" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <span role="button" data-testid={`${PROMPT_HISTORY_LIVE_ID}-older`} onMouseDown={(event) => event.preventDefault()} onClick={() => setOlderRequest((value) => value + 1)}>older</span>
        <span role="button" data-testid={`${PROMPT_HISTORY_LIVE_ID}-replace`} onMouseDown={(event) => event.preventDefault()} onClick={() => setReplaced(true)}>replace</span>
      </div>
      <Frame state={state} olderRequest={olderRequest} />
    </div>
  );
}

export function PromptHistorySearchPanelFixture() {
  const root = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new MutationObserver(() => tag(node));
    tag(node);
    observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    return () => observer.disconnect();
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div ref={root} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {promptHistorySearchPanelStates.map((state) => <Frame key={state.id} state={state} />)}
          <Live />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
