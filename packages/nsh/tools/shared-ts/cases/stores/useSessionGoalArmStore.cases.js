import { describe, expect, test } from "bun:test";
import * as m from "@/stores/useSessionGoalArmStore";

const fields = () => {
  const { armed, objectiveOverride } = m.useSessionGoalArmStore.getState();
  return { armed, objectiveOverride };
};

describe("stores/useSessionGoalArmStore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("initial state and consuming when not armed", () => {
    expect(fields());
    expect(m.useSessionGoalArmStore.getState().consume());
    expect(fields());
  });
  test("arm, consume once", () => {
    const store = m.useSessionGoalArmStore.getState();
    store.setArmed(true, "ship it");
    expect(fields());
    expect(store.consume());
    expect(fields());
    expect(store.consume());
  });
  test("override defaults to null and is dropped when disarmed", () => {
    const store = m.useSessionGoalArmStore.getState();
    store.setArmed(true);
    expect(fields());
    store.setArmed(true, "");
    expect(fields());
    store.setArmed(false, "ignored");
    expect(fields());
    store.setArmed(true, undefined);
    expect(store.consume());
  });
});
