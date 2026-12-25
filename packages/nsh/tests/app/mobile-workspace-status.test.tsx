import { expect, open, test } from "nsh/test";

const reads = (texts: string[]) => (texts.find((text) => text.startsWith("log:")) ?? "").split("messages").length - 1;
const part = (name: string) => `id:status-sections-${name}`;

test("the phone's Status tab shows the session's figures and the project in rows sized for a finger", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-context"));
  await app.waitFor("text:main");
  expect(app.layout(part("primary-context"))?.height).toBe(44);
  expect(app.layout(part("primary-branch"))?.height).toBe(44);
  expect(app.layout(part("telemetry-toggle"))?.height).toBe(36);
  expect(app.count(part("primary-session-card"))).toBe(1);
  expect(app.count(part("usage"))).toBe(0);
});

test("the branch row opens the phone's Changes tab", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-branch"));
  await app.press(part("primary-branch"));
  expect(app.texts().some((text) => text.startsWith("log:") && text.endsWith("changes"))).toBe(true);
});

test("a hidden Status tab reads nothing, and reads again when it shows", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-context"));
  expect(reads(app.texts())).toBe(1);
  await app.press("id:toggle");
  await app.waitUntil(() => app.count(part("primary-context")) === 0);
  expect(reads(app.texts())).toBe(1);
  await app.press("id:toggle");
  await app.waitFor(part("primary-context"));
  expect(reads(app.texts())).toBe(2);
});

test("the plan linked to the chat opens over the shell and leaves the drawer, and another chat's plan is not listed", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor("text:Plan own");
  expect(app.count("text:Plan other")).toBe(0);
  expect(app.count("text:1/2")).toBe(1);
  await app.press(part("contextSources-plan-0"));
  expect(app.texts().some((text) => text.startsWith("log:") && text.endsWith("plan own|leave"))).toBe(true);
});

test("the chat's workflow runs show on the phone", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("workflows-run-wfr_1"));
  expect(app.count("text:Review run")).toBe(1);
});

test("the hint of a linked issue, a linked plan and a workflow run stays open while the chat, the project and the run are updated", async () => {
  for (const [row, text] of [["contextSources-linked-0", "Own one"], ["contextSources-plan-0", "Plan own"], ["workflows-run-wfr_1", "Reviews the change"]]) {
    const app = await open("./mobile-workspace-status-app.tsx", { platform: "web", width: 500, height: 900, host: { params: { linked: "1" } } });
    await app.waitFor(part(row));
    const shown = () => app.texts().filter((line) => line.includes(text)).length;
    const before = shown();
    await app.hover(part(row));
    await app.waitUntil(() => shown() > before);
    await app.setViewport(500, 880);
    await app.waitUntil(() => app.texts().some((line) => line.endsWith("updated")));
    await app.wait(100);
    expect(shown()).toBeGreaterThan(before);
  }
});

test("unpinning asks the server and drops the row, and a refused one stays", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor("text:Refused note");
  await app.press(part("contextSources-note-1-unpin"));
  await app.waitFor("text:pins:note refused false");
  await app.press(part("contextSources-note-0-unpin"));
  await app.waitUntil(() => app.count("text:Kept note") === 0);
  expect(app.count("text:Refused note")).toBe(1);
  await app.press(part("contextSources-plan-0-unpin"));
  await app.waitUntil(() => app.count(part("contextSources-plan-0-unpin")) === 0);
  expect(app.count("text:Plan own")).toBe(1);
  expect(app.count("text:pins:note refused false|note kept false|plan own false")).toBe(1);
});

test("a skill with a file opens in Files, and one without a file opens Settings and leaves the drawer", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("contextSources-skill-1"));
  await app.press(part("contextSources-skill-0"));
  expect(app.texts().some((text) => text.startsWith("log:") && text.endsWith("files"))).toBe(true);
  expect(app.count("text:settings:closed")).toBe(1);
  await app.press(part("contextSources-skill-1"));
  expect(app.texts().some((text) => text.startsWith("log:") && text.endsWith("files|leave"))).toBe(true);
  expect(app.count("text:settings:skills.installed")).toBe(1);
});
