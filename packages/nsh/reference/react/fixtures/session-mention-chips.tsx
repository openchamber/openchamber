import { useSyncExternalStore } from "react";
import { sessionMentionChipsOf, withSessionMentionChips } from "@/components/chat/message/parts/sessionMentionChips";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { createContextPart } from "@/lib/messages/contextParts";
import type { Part } from "@/lib/opencode/model";
import { readMessageFocusInFlight, subscribeMessageFocusStatus } from "@/lib/router/messageFocus";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { sessionLinkKey } from "@/lib/sessionLinks";

import { sessionMentionChipsStates } from "../../../src/ui/session-mention-chips.states";
import type { SessionMentionChipsState } from "../../../src/ui/session-mention-chips.states";
import { Tagger } from "./tag";

function chipsOf(state: SessionMentionChipsState) {
  const parts = state.references.map((reference, index): Part => ({
    id: String(index), type: "text", sessionID: "fixture", messageID: "fixture", ...createContextPart(reference),
  }));
  if (!state.vscode) return sessionMentionChipsOf(parts);
  const previous = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
  Object.defineProperty(window, "__VSCODE_CONFIG__", { value: {}, configurable: true });
  try {
    return sessionMentionChipsOf(parts);
  } finally {
    if (previous) Object.defineProperty(window, "__VSCODE_CONFIG__", previous);
    else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
  }
}

function tagChips(root: HTMLElement) {
  for (const state of sessionMentionChipsStates) {
    const line = root.querySelector(`[data-testid="${state.id}"]`);
    const chips = Array.from(line?.querySelectorAll("button") ?? []);
    const shown = state.links.filter((link) => chipsOf(state).has(sessionLinkKey(link.target)));
    chips.forEach((chip, index) => {
      const link = shown[index];
      if (link) chip.setAttribute("data-testid", `${state.id}-${link.start}`);
    });
  }
}

export function SessionMentionChipsFixture() {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const messageId = useSyncExternalStore(subscribeMessageFocusStatus, () => readMessageFocusInFlight(sessionId));
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagChips} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sessionMentionChipsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} style={{ fontSize: 14, lineHeight: "22px" }}>
                {withSessionMentionChips(state.text, chipsOf(state), state.id)}
              </div>
            </div>
          ))}
          {sessionId === "ses_badge01" ? <span data-testid="opened-target">{sessionLinkKey({ sessionId, messageId })}</span> : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
