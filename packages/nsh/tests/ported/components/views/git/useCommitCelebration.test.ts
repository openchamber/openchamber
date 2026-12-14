import { describe, expect, open, test } from "nsh/test";

describe("commit celebration", () => {
  test("ordinary commits below the deletion threshold do not trigger fireworks", async () => {
    const app = await open("./useCommitCelebration.fixture.tsx");
    await app.press("id:plain");
    expect(app.texts()).toContain("deletion:false bursts:");
    await app.press("id:push");
    expect(app.texts()).toContain("deletion:false bursts:push:45:27;");
  });

  test("a deletion commit shows the named, formatted count and preserves burst origin", async () => {
    const app = await open("./useCommitCelebration.fixture.tsx");
    await app.press("id:delete");
    await app.waitFor("text:Docs: 412 lines retired.");
    expect(app.texts()).toContain("deletion:true bursts:deletion:45:27;");
  });

  test("commit and push defers the burst until publish and uses the late-night local time", async () => {
    const app = await open("./useCommitCelebration.fixture.tsx", { host: { params: { late: true } } });
    await app.press("id:commit-push");
    expect(app.texts()).toContain("deletion:true bursts:");
    await app.press("id:push");
    await app.waitFor("text:Pushed at 2:14 AM.");
    expect(app.texts()).toContain("deletion:true bursts:deletion:45:27;");
  });
});
