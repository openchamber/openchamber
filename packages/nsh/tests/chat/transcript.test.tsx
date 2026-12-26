import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import { turnRows } from "../../src/chat/rows";

const openChat = (width = 1280) =>
  open("../../App.tsx", { platform: "macos", width, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });

const shown = (app: App, prefix: string) => app.texts().some((text) => text.startsWith(prefix));
const longPrompt = "user-message-msg_25d1e0148001Dvt7Y2sRpHQEgc";
const shortPrompt = "user-message-msg_25d1e020d001YqHNlr403ZfO0O";

test("a standalone search shows its pattern and can open its results without a Worked fold", () => {
  const assistant: MessageShell = {
    id: "step", role: "assistant", created: 1, completed: 2, finish: "tool-calls",
    providerId: null, modelId: null, variant: null, agent: null, error: null,
    parts: [{
      id: "search", messageId: "step", kind: "tool", tool: "grep", status: "completed",
      target: "src", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
    }],
  };
  const view = (open: Set<string>) => turnRows({ id: "turn", user: null, assistant: [assistant] }, { open }, false,
    () => JSON.stringify({ input: { path: "src", pattern: "withRetry" } }));

  expect(view(new Set()).map((row) => row.kind)).toEqual(["tool"]);
  expect(view(new Set())[0]).toMatchObject({ target: "withRetry", expandable: true, open: false });
  expect(view(new Set(["x:search"]))[0]).toMatchObject({ target: "withRetry", expandable: true, open: true });
});

type ChangeState = { input: Record<string, string>; metadata?: { files: { file: string; additions: number; deletions: number }[] } };

test("a file row counts lines as its own tool reports them", () => {
  const counts = (tool: string, status: string, state: ChangeState) => {
    const assistant: MessageShell = {
      id: "step", role: "assistant", created: 1, completed: 2, finish: "tool-calls",
      providerId: null, modelId: null, variant: null, agent: null, error: null,
      parts: [{ id: "change", messageId: "step", kind: "tool", tool, status, additions: 60, deletions: 0, hasDiff: false, size: 0, live: false }],
    };
    const row = turnRows({ id: "turn", user: null, assistant: [assistant] }, { open: new Set(["fold:turn"]) }, false, () => JSON.stringify(state))
      .find((row) => row.kind === "tool");
    return row?.counts;
  };
  const files = (...changes: [number, number][]) => ({ metadata: { files: changes.map(([additions, deletions], i) => ({ file: `src/${i}.ts`, additions, deletions })) } });

  expect(counts("write", "error", { input: { path: "src/a.ts", content: "a\nb\nc" } })).toEqual({ added: 3, removed: null });
  expect(counts("write", "completed", { input: { path: "src/a.ts", content: "a\nb" }, ...files([9, 4]) })).toEqual({ added: 2, removed: null });
  expect(counts("write", "completed", { input: { path: "src/a.ts", content: "" } })).toBeNull();
  expect(counts("edit", "completed", { input: { path: "src/a.ts" }, ...files([5, 0]) })).toEqual({ added: 5, removed: 0 });
  expect(counts("edit", "error", { input: { path: "src/a.ts" } })).toBeNull();
  expect(counts("patch", "completed", { input: {}, ...files([0, 6]) })).toEqual({ added: 0, removed: 6 });
  expect(counts("read", "completed", { input: { path: "src/a.ts" } })).toBeNull();
});

test("a Script row keeps its command preview and carries the truncation of a completed result, open or closing", () => {
  const code = "const count = 6000;\nreturn count;";
  const script = (open: boolean, status: string, metadata: Record<string, unknown>) => {
    const assistant: MessageShell = {
      id: "step", role: "assistant", created: 1, completed: 2, finish: "tool-calls",
      providerId: null, modelId: null, variant: null, agent: null, error: null,
      parts: [{
        id: "script", messageId: "step", kind: "tool", tool: "execute", status,
        additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
      }],
    };
    const keys = new Set(open ? ["fold:turn", "x:script"] : ["fold:turn"]);
    const row = turnRows({ id: "turn", user: null, assistant: [assistant] }, { open: keys }, false,
      () => JSON.stringify({ input: { code }, metadata })).find((row) => row.kind === "tool");
    return row?.script;
  };

  expect(script(false, "completed", { truncated: true })?.truncation).toEqual({});
  expect(script(true, "completed", { truncated: true, outputPath: "/tmp/report" })).toMatchObject({
    truncation: { outputPath: "/tmp/report" },
  });
  expect(script(true, "completed", { truncated: true })?.truncation).toEqual({});
  expect(script(true, "completed", { outputPath: "/tmp/report" })?.truncation).toBeNull();
  expect(script(true, "error", { truncated: true })?.truncation).toBeNull();
});

async function scrollToPrompt(app: App, prompt: string) {
  const selector = `id:${prompt}-text`;
  await app.waitFor("id:transcript");
  for (let step = 0; step < 12 && !app.shows(selector); step += 1) {
    await app.scroll("id:transcript", -400);
  }
  await app.waitFor(selector);
}

test("the counts of a changed file stand right after its name", async () => {
  const app = await openChat();
  await app.waitFor("text:Edit File >> nth=0");
  const counts = app.layout("id:tool-counts-call_main_2_2_1");
  const name = app.layout("id:tool-detail-call_main_2_2_1");
  expect(counts).not.toBeNull();
  const gap = (counts?.x ?? 0) - ((name?.x ?? 0) + (name?.width ?? 0));
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);
});

test("patch rows on a remote machine name their files as the edit row beside them does", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-patches" } } });
  await app.waitUntil(() => app.texts().includes("Patched."), { timeout: 5000 });
  if (!app.shows("id:tool-detail-patch_one")) await app.press("text:Worked · >> nth=0");
  await app.waitFor("id:tool-detail-patch_one");
  const texts = app.texts();
  expect(texts.slice(texts.indexOf("Apply Patch"), texts.indexOf("Patched."))).toEqual([
    "Apply Patch", "src/api", "/", "retry.ts", "+3 −1",
    "Apply Patch", "a.ts", "+2 −0", "b.ts", "+0 −4",
    "Edit File", "src/api", "/", "retry.ts", "+5 −2",
  ]);
  expect(app.count("role:button[Open file]")).toBe(2);
  await app.hover("text:b.ts");
  await app.waitUntil(() => app.texts().includes("src/deep/b.ts"), { timeout: 3000 });
});

test("folding a finished turn hides its work and keeps the answer and footer", async () => {
  const app = await openChat();
  await app.waitFor("text:Edit File >> nth=0");
  await app.press("text:Worked ·");
  await app.waitUntil(() => !app.texts().includes("Edit File") && shown(app, "Готово."));
  expect(app.texts()).toContain("Worked ·");
  expect(app.texts()).toContain("Stream 20000CPS");
  expect(app.texts()).toContain("build");
  expect(app.texts()).toContain("0.9s");

  await scrollToPrompt(app, longPrompt);
  expect(app.texts()).toContain("Коли я переходжу з інбоксу в розмову, у вкладці Network іноді двічі видно GET /conversations, а потім вилазить тост «aborted». Розберись, чому повтор продовжується після того, як список розмонтувався?");
});

test("a long prompt collapses to two lines with Show more and toggles; a short one has no toggle", async () => {
  const app = await openChat(800);
  await scrollToPrompt(app, shortPrompt);
  expect(app.count(`id:${shortPrompt}-text`)).toBe(1);
  expect(app.count(`id:${shortPrompt}-toggle`)).toBe(0);
  await scrollToPrompt(app, longPrompt);

  const toggle = `id:${longPrompt}-toggle`;
  await app.waitFor(toggle);
  expect(app.accessibility(toggle)?.role).toBe("button");
  expect(app.accessibility(toggle)?.expanded).toBe(false);
  expect(app.accessibility(toggle)?.name).toBe("Show more");
  expect(app.layout(`id:${longPrompt}-text`)?.height).toBe(48);

  await app.press(toggle);
  await app.waitUntil(() => app.accessibility(toggle)?.name === "Show less", { timeout: 2000 });
  expect(app.accessibility(toggle)?.expanded).toBe(true);
  expect(app.layout(`id:${longPrompt}-text`)?.height).toBeGreaterThan(48);

  await app.press(toggle);
  await app.waitUntil(() => app.accessibility(toggle)?.name === "Show more", { timeout: 2000 });
  expect(app.layout(`id:${longPrompt}-text`)?.height).toBe(48);
});

test("the last turns open fully: groups, edits with their diffs, reasoning", async () => {
  const app = await openChat();
  await app.waitUntil(() => app.texts().includes("Edit File"), { timeout: 5000 });
  expect(app.texts()).toContain("+9 −1");
  expect(app.texts()).toContain("Thinking");
  // A path reads as its dimmed folder and its name.
  expect(app.texts().join("")).toContain("src/api/retry.ts");
});

test("a fold closes and opens again", async () => {
  const app = await openChat();
  await app.waitUntil(() => app.texts().includes("Edit File"), { timeout: 5000 });
  await app.press("text:Worked ·");
  await app.waitUntil(() => !app.texts().includes("Edit File"), { timeout: 2000 });
  await app.press("text:Worked ·");
  await app.waitUntil(() => app.texts().includes("Edit File"), { timeout: 2000 });
});

// The action rows click `text=Worked ·`: React draws the fold title as its own span, then the description
// (React's TurnFoldView and activityDescriptionNodes). Two edits of one file are one changed file.
test("a finished turn's fold reads as React's: Worked ·, the changed files with their counts, then the other work", async () => {
  const app = await openChat();
  await app.waitFor("text:Worked ·", { timeout: 5000 });
  await app.press("text:Worked ·");
  await app.waitUntil(() => !app.texts().includes("Edit File"));
  expect(app.texts()).toContain("Changed 1 file");
  expect(app.texts()).toContain("+12");
  expect(app.texts()).toContain("−2");
  expect(app.texts()).toContain("· Ran 1 command · Explored codebase");
  expect(app.texts().some((text) => text.startsWith("Worked · "))).toBe(false);
  expect(app.texts()).not.toContain("2 files changed");

  // React's title on the truncated rest: every label, joined by " · ".
  expect(app.texts()).not.toContain("Ran 1 command · Explored codebase");
  await app.hover("id:activity-description-rest >> nth=0");
  await app.waitUntil(() => app.texts().includes("Ran 1 command · Explored codebase"), { timeout: 3000 });
});

test("a reasoning row is named for what pressing it does, as React's reasoning trace header", async () => {
  const app = await openChat();
  await app.waitFor("label:Expand reasoning trace");
  expect(app.accessibility("label:Expand reasoning trace >> nth=0")?.expanded).toBe(false);
  const opened = app.count("label:Collapse reasoning trace");
  await app.press("label:Expand reasoning trace >> nth=0");
  await app.waitUntil(() => app.count("label:Collapse reasoning trace") === opened + 1);
  expect(app.accessibility("label:Collapse reasoning trace >> nth=0")?.expanded).toBe(true);
  await app.press("label:Collapse reasoning trace >> nth=0");
  await app.waitUntil(() => app.count("label:Collapse reasoning trace") === opened, { timeout: 2000 });
});

test("sending replays the recorded turn below the new prompt", async () => {
  const app = await openChat();
  await app.waitUntil(() => shown(app, "Worked"), { timeout: 5000 });
  await app.type("id:composer-input", "Explain the next part in depth.");
  await app.press("id:send");
  await app.waitUntil(() => app.texts().includes("Explain the next part in depth."), { timeout: 5000 });
  await app.waitUntil(() => app.texts().includes("Working…"), { timeout: 5000 });
  await app.waitUntil(() => app.texts().includes("perf/agent-20tools-300cps"), { timeout: 10_000 });
});

test("prompts do not pin over the reply above them unless sticky prompts are on, so the first reply shows in full", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1454, height: 841, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
  const prompt1 = "id:transcript-row-u:msg_25d1e0148001Dvt7Y2sRpHQEgc";
  const reply1 = "id:transcript-row-t:msg_25d1e01610017NDF0j9cdllrUt:text:0";
  const prompt2 = "id:transcript-row-u:msg_25d1e020d001YqHNlr403ZfO0O";
  await app.waitFor(prompt2);
  const list = app.layout("id:transcript");
  // At the end: the first prompt is not pinned at the list's top over the end of the first reply.
  const pinned = app.layout(prompt1);
  expect(pinned === null || pinned.y + pinned.height <= (list?.y ?? 0) || pinned.y > (list?.y ?? 0)).toBe(true);

  // From the top: the first reply is drawn in order, heading, code and table, between the two prompts.
  await app.scroll("id:transcript", -3000);
  await app.wait(300);
  const reply = app.layout(reply1);
  expect(reply?.height ?? 0).toBeGreaterThan(600);
  const heading = app.layout(`${reply1} >> text:Що відбувається, коли запит скасовано`);
  const code = app.layout(`${reply1} >> text:/isAbortError\\(error\\)\\) throw error/ >> nth=0`);
  const table = app.layout(`${reply1} >> text:Сервер відповів 404`);
  for (const box of [heading, code, table]) expect(box?.height ?? 0).toBeGreaterThan(0);
  expect((app.layout(prompt1)?.y ?? 0) < (heading?.y ?? 0)).toBe(true);
  expect((heading?.y ?? 0) < (code?.y ?? 0)).toBe(true);
  expect((code?.y ?? 0) < (table?.y ?? 0)).toBe(true);
});
