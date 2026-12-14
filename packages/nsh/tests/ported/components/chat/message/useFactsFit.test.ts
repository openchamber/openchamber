import { describe, expect, open, test } from "nsh/test";

import { fitFacts } from "../../../../../src/ported/components/chat/message/useFactsFit";

const openFacts = () => open("./useFactsFit.fixture.tsx");

describe("useFactsFit", () => {
  test("late mount measures and subscribes, and unmount releases the listener", async () => {
    const app = await openFacts();
    expect(app.texts()).toContain("reads:0 subscriptions:0 hidden:");
    await app.press("id:mount");
    expect(app.texts()).toContain("reads:1 subscriptions:1 hidden:duration");
    await app.press("id:unmount");
    await app.press("id:layout");
    expect(app.texts()).toContain("reads:1 subscriptions:0 hidden:duration");
  });

  test("unchanged renders do not measure; changed text refits once", async () => {
    const app = await openFacts();
    await app.press("id:mount");
    await app.press("id:tick");
    await app.press("id:tick");
    expect(app.texts()).toContain("reads:1 subscriptions:1 hidden:duration");
    await app.press("id:text");
    expect(app.texts()).toContain("reads:2 subscriptions:1 hidden:duration");
  });

  test("widening the containing footer restores facts and a wider font hides them again", async () => {
    const app = await openFacts();
    await app.press("id:mount");
    await app.press("id:layout");
    expect(app.texts()).toContain("reads:2 subscriptions:1 hidden:");
    await app.press("id:font");
    expect(app.texts()).toContain("reads:3 subscriptions:1 hidden:duration,agent");
  });

  test("leaves a one-point tolerance and removes facts in ascending priority", () => {
    const facts = [{ id: "agent", priority: 1, width: 40 }, { id: "effort", priority: 0, width: 10 }];
    let hidden: string[] = [];
    let availableWidth = 149;
    const target = {
      contentKey: () => "model, effort, agent",
      readMeasurements: () => ({ availableWidth, modelWidth: 100, facts }),
      setHidden: (ids: ReadonlySet<string>) => { hidden = [...ids]; },
      subscribeLayout: () => () => {},
    };
    fitFacts(target);
    expect(hidden).toEqual([]);
    availableWidth = 139;
    fitFacts(target);
    expect(hidden).toEqual(["effort"]);
    availableWidth = 100;
    fitFacts(target);
    expect(hidden).toEqual(["effort", "agent"]);
  });
});
