import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CALLS_KEY } from "./lead-keys";

const openLead = (params: Record<string, string> = {}, width = 520) =>
  open("./lead-app.tsx", { platform: "macos", width, height: 1400, host: { params } });
const calls = (app: App): string[] => JSON.parse(app.storage()[CALLS_KEY] ?? "[]");

describe("a lead's Overview", () => {
  test("shows the summary, directions, the track that is no direction, the pool and the open question only", async () => {
    const app = await openLead();
    await app.waitFor("text:Two directions move, the parser is done.");
    const texts = app.texts().join("\n");
    expect(texts).toContain("Settings");
    expect(texts).toContain("Pages are in review");
    expect(texts).toContain("port the icon set");
    expect(texts).not.toContain("shown as a direction");
    expect(texts).toContain("Where do settings live?");
    expect(texts).not.toContain("Answered already?");
    expect(app.count("id:lead-overview-results-pool-pool_1")).toBe(1);
    expect(app.count("id:lead-overview-footer")).toBe(1);
  });

  test("the strip counts only the questions nobody answered", async () => {
    const app = await openLead();
    await app.waitFor("id:strip-waiting");
    expect(app.texts().slice(-4)).toEqual(["1", "Chat", "/", "Activity"]);
  });

  test("the strip switches between Chat and Activity, and opens on Chat", async () => {
    const app = await openLead();
    await app.waitFor("id:strip-chat");
    const pressed = () => ["chat", "activity"].map((view) => app.accessibility(`id:strip-${view}`)?.pressed === "true");
    expect(pressed()).toEqual([true, false]);
    await app.press("id:strip-activity");
    expect(pressed()).toEqual([false, true]);
    await app.press("id:strip-activity");
    expect(pressed()).toEqual([false, true]);
    await app.press("id:strip-chat");
    expect(pressed()).toEqual([true, false]);
  });

  test("the last choice sends the answers, and the sent card stays", async () => {
    const app = await openLead();
    await app.waitUntil(() => app.texts().includes("Where do settings live?") && !app.texts().includes("Answered already?"));
    await app.press("id:lead-overview-suggestion-0-accept");
    expect(calls(app)).not.toContain("lead.answer");
    const sources = () => app.texts()[app.texts().indexOf("Sources") + 1];
    expect(sources()).toBe("2");
    await app.press("text:Dialog");
    await app.waitUntil(() => calls(app).includes("lead.answer"));
    await app.waitFor("text:Sent");
    expect(app.texts()).toContain("Where do settings live?");
    expect(sources()).toBe("1");
    expect(app.count("id:strip-waiting")).toBe(0);
  });

  test("a suggestion waits until the earlier answers are read, and the read repeats after a failure", async () => {
    const app = await openLead({ messages: "fail" });
    await app.waitFor("id:lead-overview-suggestion-0-accept");
    expect(app.accessibility("id:lead-overview-suggestion-0-accept")?.disabled).toBe(true);
    await app.host.send("heal");
    await app.waitUntil(() => app.accessibility("id:lead-overview-suggestion-0-accept")?.disabled !== true);
    expect(app.texts()).not.toContain("Answered already?");
  });

  test("a lead that moved to another folder opens and reads there", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-suggestion-0-accept");
    await app.host.send("move");
    await app.waitUntil(() => calls(app).some((entry) => entry.startsWith("messages:") && entry.includes("/repo/moved")));
    await app.press("id:strip");
    await app.waitUntil(() => calls(app).includes("panel-folder:/repo/moved"));
  });

  test("a direction opens its own page with its agents, and back returns", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-direction-dir_a");
    await app.press("id:lead-overview-direction-dir_a");
    await app.waitFor("id:lead-overview-results-agent-ses_child");
    expect(app.count("id:lead-overview-intro")).toBe(0);
    await app.press("id:lead-overview-back");
    await app.waitFor("id:lead-overview-intro");
  });

  test("a wide panel lists the directions and the brief beside the page", async () => {
    const app = await openLead({}, 900);
    await app.waitFor("id:lead-overview-nav-dir_a");
    await app.press("id:lead-overview-nav-brief");
    await app.waitFor("text:Keep it small.");
    expect(app.count("id:lead-overview-back")).toBe(0);
  });

  test("a pool opens its tasks, and a task its details", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-results-pool-pool_1-toggle");
    await app.press("id:lead-overview-results-pool-pool_1-toggle");
    await app.waitFor("text:Which voice?");
    await app.press("id:lead-overview-results-pool-pool_1-task-appearance");
    await app.waitFor("text:Port the Appearance page in full");
  });

  test("decisions open closed and say what replaced what", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-results-decisions-toggle");
    expect(app.texts()).not.toContain("Keep SQLite");
    await app.press("id:lead-overview-results-decisions-toggle");
    expect(app.texts()).toContain("Keep SQLite");
    expect(app.texts().join("\n")).toContain("Superseded");
  });

  test("Agents takes the panel's place, and the strip's button brings Overview back", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-intro");
    await app.press("id:lead-tabs-agents");
    expect(app.count("id:lead-overview-intro")).toBe(0);
    await app.press("id:strip");
    await app.waitFor("id:lead-overview-intro");
    expect(calls(app)).toContain("panel:subagents");
  });

  test("the settings turn the strategy review off", async () => {
    const app = await openLead();
    await app.waitFor("id:lead-overview-intro");
    await app.press("id:lead-settings");
    await app.press("id:lead-settings-review");
    await app.waitUntil(() => calls(app).includes("lead.strategy:false"));
  });

  test("a failed read says so and Retry reads again", async () => {
    const app = await openLead({ failing: "true" });
    await app.waitFor("text:Retry");
    expect(app.texts()).toContain("Where do settings live?");
    await app.host.send("heal");
    await app.press("text:Retry");
    await app.waitFor("id:lead-overview-intro");
  });

  test("in a window of its own the strip opens the Overview as a dialog", async () => {
    const app = await openLead({ standalone: "true" });
    await app.press("id:strip");
    await app.waitFor("id:strip-panel-overview-intro");
  });

  test("any other session shows its agents and no strip", async () => {
    const app = await openLead({ lead: "off" });
    expect(app.count("id:strip")).toBe(0);
    expect(app.count("id:lead-tabs")).toBe(0);
    expect(app.count("id:lead")).toBe(1);
  });
});
