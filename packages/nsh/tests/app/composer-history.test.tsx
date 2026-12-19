import { describe, expect, open, test } from "nsh/test";

const INPUT = "id:composer-input";
const PANEL = "id:composer-form-history";

const openComposer = (scenario = "session") =>
  open("./composer-history-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: scenario } } });

describe("the composer's prompt history", () => {
  test("ArrowUp in an empty composer recalls the session's prompts, newest first, as React's", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Fix the retry in retry.ts");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Read the retry helper");
    await app.keyboard.press("down");
    await app.waitUntil(() => app.value(INPUT) === "Fix the retry in retry.ts");
  });

  test("arrows step from either end of an unchanged recall, and an edit gives them back to the caret", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Fix the retry in retry.ts");
    await app.keyboard.press("end");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Read the retry helper");
    await app.keyboard.press("end");
    await app.keyboard.press("x");
    await app.waitUntil(() => app.value(INPUT) === "Read the retry helperx");
    await app.keyboard.press("down");
    await app.keyboard.press("home");
    await app.keyboard.press("up");
    expect(app.value(INPUT)).toBe("Read the retry helperx");
  });

  test("typed text is never swapped for history, wherever the caret is", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "my draft");
    await app.keyboard.press("home");
    await app.keyboard.press("up");
    expect(app.value(INPUT)).toBe("my draft");
  });

  test("mod+up in the composer opens the history search with the prompts, as React's search_prompt_history", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(PANEL);
    expect(app.texts()).toContain("Read the retry helper");
    expect(app.texts()).toContain("Fix the retry in retry.ts");
  });

  test("a pick puts the prompt in the composer and closes the search", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(`${PANEL}-row-0`);
    await app.press(`${PANEL}-row-0`);
    await app.waitUntil(() => app.count(PANEL) === 0);
    expect(app.value(INPUT)).toBe("Read the retry helper");
  });

  test("closing the search gives the composer the focus back", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(`${PANEL}-close`);
    await app.press(`${PANEL}-close`);
    await app.waitUntil(() => app.count(PANEL) === 0);
    await app.keyboard.press("x");
    await app.waitUntil(() => app.value(INPUT) === "x");
  });

  test("a new-session draft shows the global history when the scope is global, as React's draft identity", async () => {
    const app = await openComposer("draft-global");
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(PANEL);
    expect(app.texts()).toContain("Fix the retry in retry.ts");
  });

  test("a new-session draft has its own history when the scope is the session, as React's draft key", async () => {
    const app = await openComposer("draft-session");
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(PANEL);
    expect(app.texts()).toContain("Draft-only prompt");
    expect(app.texts()).not.toContain("Fix the retry in retry.ts");
  });

  test("mod+up leaves an open autocomplete alone, as React's guard does", async () => {
    const app = await openComposer("autocomplete");
    await app.waitFor(INPUT);
    await app.type(INPUT, "@");
    await app.waitFor("id:suggestions");
    await app.keyboard.press("mod+up");
    expect(app.count(PANEL)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:suggestions") === 0);
    await app.keyboard.press("mod+up");
    await app.waitFor(PANEL);
  });

  test("mod+up leaves a pending large-paste offer alone, as React's guard does", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.paste(INPUT, { text: Array.from({ length: 40 }, (_, line) => `log line ${line}`).join("\n") });
    await app.waitFor("id:composer-form-paste-choice");
    await app.keyboard.press("mod+up");
    expect(app.count(PANEL)).toBe(0);
  });

  test("the open search reports its height to the chat column and withdraws it once closed", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(PANEL);
    await app.waitFor("text:clearance:true");
    await app.keyboard.press("escape");
    await app.waitFor("text:clearance:none");
  });
});
