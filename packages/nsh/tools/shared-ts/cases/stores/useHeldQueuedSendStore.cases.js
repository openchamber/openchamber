import { describe, expect, test } from "bun:test";
import * as m from "@/stores/useHeldQueuedSendStore";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import { useInputStore } from "@/sync/input-store";

const held = () => m.useHeldQueuedSendStore.getState().held;
const part = (text) => ({ text, synthetic: true });
const clean = () => {
  for (const key of Object.keys(held())) m.useHeldQueuedSendStore.getState().take(key);
  useSessionGoalArmStore.getState().setArmed(false);
  useInputStore.getState().setPendingSyntheticParts(null);
  useInputStore.getState().setPendingSyntheticParts(null, "mailbox-1");
};

describe("stores/useHeldQueuedSendStore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("hold merges per draft and take empties it", () => {
    const store = m.useHeldQueuedSendStore.getState();
    try {
      store.hold("d1", { goal: null, synthetic: [] });
      expect(held());
      store.hold("d1", { goal: null, synthetic: [part("a")] });
      store.hold("d1", { goal: { objective: "ship" }, synthetic: [part("b")] });
      store.hold("d1", { goal: null, synthetic: [part("c")] });
      store.hold("d2", { goal: { objective: null }, synthetic: [] });
      expect(held());
      expect([store.take("d1"), store.take("d1"), store.take("none"), held()]);
    } finally {
      clean();
    }
  });
  test("applying arms the goal and appends synthetic parts", () => {
    const state = () => {
      const goal = useSessionGoalArmStore.getState();
      const input = useInputStore.getState();
      return [goal.armed, goal.objectiveOverride, input.getPendingSyntheticParts(null), input.getPendingSyntheticParts("mailbox-1")];
    };
    try {
      m.applyHeldQueuedSend({ goal: null, synthetic: [] }, null);
      expect(state());
      m.applyHeldQueuedSend({ goal: { objective: "ship" }, synthetic: [part("a")] }, null);
      m.applyHeldQueuedSend({ goal: null, synthetic: [part("b")] }, null);
      expect(state());
      m.applyHeldQueuedSend({ goal: { objective: null }, synthetic: [part("p")] }, "mailbox-1");
      expect(state());
    } finally {
      clean();
    }
  });
});
