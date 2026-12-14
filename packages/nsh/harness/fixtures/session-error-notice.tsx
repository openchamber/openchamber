import { computed, host, platform, signal, View } from "nsh";

import { findRecordedTurnError, readLastMessageState } from "@/components/chat/sessionErrorNoticeState";
import { getLastConversationMessage } from "@/lib/opencode/model";
import type { Message } from "@/lib/opencode/model";

import { SessionErrorNotice } from "../../src/ui/session-error-notice";
import { sessionErrorNoticeLayout, sessionErrorNoticeStates } from "../../src/ui/session-error-notice.states";
import type { SessionErrorNoticeState } from "../../src/ui/session-error-notice.states";
import { probe } from "../probe";

function NoticeCase({ state, timed }: { state: SessionErrorNoticeState; timed: boolean }) {
  const { id, width, direction, props: { directoryHistory: history, ...props } } = state;
  const replyArrived = signal(false);
  const historyForTimer = history && {
    ...history,
    message: { [props.sessionId]: [
      { id: "fresh-prompt", role: "user" as const, sessionID: props.sessionId, time: { created: Date.now() } },
    ] },
  };
  const refreshedHistory = () => {
    const current = timed ? historyForTimer : history;
    if (!current || !replyArrived()) return current;
    const reply: Message = {
      id: `${id}-recovered`, sessionID: props.sessionId, role: "assistant", time: { created: Date.now() },
      agent: "build", modelID: "model", providerID: "provider", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    };
    return {
      ...current,
      message: { ...current.message, [props.sessionId]: [...(current.message[props.sessionId] ?? []), reply] },
    };
  };
  const refetch = probe(`${id}-refetch`);
  let rechecks = 0;
  const messages = computed(() => refreshedHistory()?.message[props.sessionId]);
  const lastMessage = computed(() => readLastMessageState(getLastConversationMessage(messages())));
  const storedFailure = computed(() => {
    const current = refreshedHistory();
    const session = current?.session.find(({ id }) => id === props.sessionId);
    if (session?.outcome !== "failed" && session?.outcome !== "interrupted") return null;
    const parts = session.parentID ? current?.message[session.parentID]?.flatMap((message) => current?.part[message.id] ?? []) ?? [] : [];
    const parentToolError = parts.flatMap((part) => part.type === "tool" && part.state.status === "error" && part.state.metadata?.sessionID === props.sessionId
      ? [part.state.error.trim()] : []).find(Boolean) ?? null;
    return { outcome: session.outcome, recordedError: findRecordedTurnError(messages()), parentToolError };
  });

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SessionErrorNotice
        {...props}
        lastMessage={lastMessage()}
        storedFailure={storedFailure()}
        testID={id}
        onShowOpenCodeStatus={probe(`${id}-status`)}
        refetchSessionMessages={host.params.noReader === "true" ? undefined : async () => {
          refetch();
          rechecks += 1;
          if (host.params.recover === "true" && rechecks === 2) replyArrived.set(true);
          if (host.params.offline === "true") throw new Error("offline");
        }}
      />
    </View>
  );
}

export function SessionErrorNoticeFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  const states = selected ? sessionErrorNoticeStates.filter(({ id }) => id === selected) : sessionErrorNoticeStates;
  const { width, gap, padding } = sessionErrorNoticeLayout;

  return (
    <View
      testID="fixture"
      class={`self-start items-start bg-background antialiased ${selected ? "grid grid-cols-1" : "grid grid-cols-2"}`}
      style={{ width: selected ? width + padding * 2 : width * 2 + gap + padding * 2, gap, padding }}
    >
      {states.map((state) => <NoticeCase state={state} timed={host.params.timed === "true"} />)}
    </View>
  );
}
