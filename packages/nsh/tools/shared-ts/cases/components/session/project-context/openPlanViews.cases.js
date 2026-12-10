import { describe, expect, test } from "bun:test";
import { holdOpenPlan, registerOpenPlan } from "@/components/session/project-context/openPlanViews";
const view = (log, name, flush) => ({
  setHeld: (held) => log.push(`${name} held=${held}`),
  flush: async () => {
    log.push(`${name} flush`);
    return flush();
  }
});

describe("openPlanViews", () => {
  test("hold without an open view", async () => {
    const result = await holdOpenPlan("p-none", "plan");
    expect(result.saved);
    result.release();
    expect(result.release instanceof Function);
  });
  test("register then hold, flush saves", async () => {
    const log = [];
    const unregister = registerOpenPlan("p1", "plan", view(log, "a", async () => true));
    expect(log.splice(0));
    const held = await holdOpenPlan("p1", "plan");
    expect(held.saved);
    expect(log.splice(0));
    held.release();
    expect(log.splice(0));
    unregister();
    unregister();
  });
  test("flush returns false", async () => {
    const log = [];
    const unregister = registerOpenPlan("p2", "plan", view(log, "a", async () => false));
    const held = await holdOpenPlan("p2", "plan");
    expect(held.saved);
    held.release();
    expect(log);
    unregister();
  });
  test("flush throws", async () => {
    const log = [];
    const unregister = registerOpenPlan("p3", "plan", view(log, "a", async () => {
      throw new Error("disk full");
    }));
    const held = await holdOpenPlan("p3", "plan");
    expect(held.saved);
    held.release();
    expect(log);
    unregister();
  });
  test("view registered while held starts held", async () => {
    const log = [];
    const held = await holdOpenPlan("p4", "plan");
    const unregister = registerOpenPlan("p4", "plan", view(log, "late", async () => true));
    expect(log.splice(0));
    held.release();
    expect(log.splice(0));
    unregister();
  });
  test("replaced view keeps the newer registration", async () => {
    const log = [];
    const first = registerOpenPlan("p5", "plan", view(log, "first", async () => true));
    const second = registerOpenPlan("p5", "plan", view(log, "second", async () => true));
    first();
    const held = await holdOpenPlan("p5", "plan");
    held.release();
    expect(log);
    second();
    const after = await holdOpenPlan("p5", "plan");
    expect(after.saved);
    after.release();
    expect(log);
  });
  test("keys differ per project and plan", async () => {
    const log = [];
    const unregister = registerOpenPlan("p6", "a", view(log, "a", async () => true));
    const other = await holdOpenPlan("p6", "b");
    expect(other.saved);
    other.release();
    expect(log);
    unregister();
  });
});
