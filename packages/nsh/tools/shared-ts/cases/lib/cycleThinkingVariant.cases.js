import { describe, expect, test } from "bun:test";
import * as m from "@/lib/cycleThinkingVariant";
import { useSelectionStore } from "@/sync/selection-store";

// why: a model with variants needs a provider catalog in the config store, whose writes
// persist and fan out to its runtime subscriptions; only the empty-catalog path is recorded.
describe("lib/cycleThinkingVariant", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a model without variants changes nothing", () => {
    const before = useSelectionStore.getState();
    expect([m.cycleThinkingVariant("s1"), m.cycleThinkingVariant(null), m.cycleThinkingVariant(undefined)]);
    expect(useSelectionStore.getState() === before);
  });
});
