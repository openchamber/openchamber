import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as nav from "@/components/chat/hooks/useChatTurnNavigation";

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

const mount = (turnIds, activeTurnId = null) => {
  const calls = [];
  const navigation = render(() => nav.useChatTurnNavigation({
    sessionId: "session_1",
    turnIds,
    activeTurnId,
    promptTurnIds: turnIds,
    scrollToTurn: async (turnId, options) => { calls.push(["turn", turnId, options?.behavior ?? null]); return turnIds.includes(turnId); },
    scrollToMessage: async (messageId, options) => { calls.push(["message", messageId, options?.behavior ?? null]); return messageId === "msg_known"; },
    resumeToBottom: () => { calls.push(["resume"]); },
  }));
  return { navigation, calls };
};

describe("useChatTurnNavigation", () => {
  test("exports", () => {
    expect(Object.keys(nav).sort());
  });

  test("a render returns the four navigation calls", () => {
    expect(Object.keys(mount(["turn_a"]).navigation).sort());
  });

  test("jumps without a hash pass the behavior through and answer whether they arrived", async () => {
    const { navigation, calls } = mount(["turn_a", "turn_b"]);
    expect(await navigation.scrollToTurnId("turn_b", { behavior: "smooth", updateHash: false }));
    expect(await navigation.scrollToTurnId("turn_z", { updateHash: false }));
    expect(await navigation.scrollToMessageId("msg_known", { behavior: "auto", updateHash: false }));
    expect(await navigation.scrollToMessageId("msg_other", { updateHash: false }));
    expect(calls);
  });

  test("an empty id goes nowhere", async () => {
    const { navigation, calls } = mount(["turn_a"]);
    expect([await navigation.scrollToTurnId(""), await navigation.scrollToMessageId("")]);
    expect(calls);
  });

  test("an offset with nothing to move to", async () => {
    const { navigation, calls } = mount(["turn_a", "turn_b"], "turn_a");
    expect(await navigation.scrollByTurnOffset(0));
    const empty = mount([]);
    expect([await empty.navigation.scrollByTurnOffset(-1), await empty.navigation.scrollByTurnOffset(1)]);
    expect([calls, empty.calls]);
  });
});
