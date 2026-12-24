import { signal, Text, View } from "nsh";

import type { Part } from "@/lib/opencode/model";
import type { SessionLinkTarget } from "@/lib/sessionLinks";

import { sessionMentionChipsOf, withSessionMentionChips } from "../../src/ui/session-mention-chips";
import { sessionMentionChipsStates } from "../../src/ui/session-mention-chips.states";
import type { SessionMentionChipsState } from "../../src/ui/session-mention-chips.states";

const keyOf = (target: SessionLinkTarget) => `${target.sessionId}:${target.messageId ?? ""}`;

const chipsOf = (state: SessionMentionChipsState) => {
  const parts: Part[] = state.references.map((_, index) => ({
    id: String(index), type: "text", text: "", sessionID: "fixture", messageID: "fixture",
  }));
  return sessionMentionChipsOf(parts, {
    isVSCodeRuntime: state.vscode,
    readContextPart: (part) => state.references[Number(part.id)] ?? null,
    sessionLinkKey: keyOf,
  });
};

export function SessionMentionChipsFixture() {
  const opened = signal("");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionMentionChipsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id}>{state.text ? <Text class="text-[14px] leading-[22px]">
            {withSessionMentionChips(state.text, chipsOf(state), state.id, {
              findSessionLinks: () => state.links,
              sessionLinkKey: keyOf,
              onOpenSessionLink: (sessionId, messageId) => opened.set(keyOf({ sessionId, messageId })),
            })}
          </Text> : null}</View>
        </View>
      ))}
      {opened() ? <Text testID="opened-target">{opened()}</Text> : null}
    </View>
  );
}
