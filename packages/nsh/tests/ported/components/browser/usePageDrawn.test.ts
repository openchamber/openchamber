import { describe, expect, open, test } from "nsh/test";

describe("drawn page input", () => {
  test("uses one deadline while drawn and restores stage and focus after completion or timeout", async () => {
    const app = await open("./usePageDrawn.fixture.tsx", { clock: {} });
    await app.press("id:start");
    expect(app.texts()).toContain("drawn:true deadline:12000");
    expect(app.texts()).toContain("reveals:1 drawn:false listens:0 restored:1 ran:1");
    await app.press("id:hold");
    expect(app.texts()).toContain("reveals:2 drawn:true listens:1 restored:1 ran:2");
    await app.clock?.runFor(12_001);
    expect(app.texts()).toContain("The page did not take the input in time. Take a snapshot to see its state.");
    expect(app.texts()).toContain("reveals:2 drawn:false listens:0 restored:2 ran:2");
    await app.press("id:start");
    expect(app.texts()).toContain("reveals:3 drawn:false listens:0 restored:3 ran:3");
  });

  test("leaves focus alone after the user acts", async () => {
    const app = await open("./usePageDrawn.fixture.tsx", { clock: {} });
    await app.press("id:hold");
    await app.press("id:user");
    await app.press("id:finish");
    expect(app.texts()).toContain("reveals:1 drawn:false listens:0 restored:0 ran:1");
  });

  test("does not call input when no frames are drawn or the frame wait uses the deadline", async () => {
    for (const params of [{ undrawn: true }, { slowFrames: true }]) {
      const app = await open("./usePageDrawn.fixture.tsx", { clock: {}, host: { params } });
      await app.press("id:start");
      await app.clock?.runFor(12_100);
      if (params.slowFrames) await app.press("id:frames");
      expect(app.texts()).toContain("reveals:1 drawn:false listens:0 restored:0 ran:0");
    }
  });
});
