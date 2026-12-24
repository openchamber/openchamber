import { describe, expect, open, test } from "nsh/test";

const INPUT = "id:composer-input";
const HISTORY = "id:composer-form-history";
const PANEL = `${HISTORY}-panel`;
const MENTIONS = "text:↑↓ navigate • Enter select • Esc close";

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

  // The app after `keys` in an empty composer, pressed before the server answered for the prompts.
  const pressedEarly = async (keys: string[], scenario = "late") => {
    const app = await openComposer(scenario);
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    for (const key of keys) await app.keyboard.press(key);
    return app;
  };

  test("ArrowUp before the prompts arrived recalls them once they do, one for each press", async () => {
    const app = await pressedEarly(["up", "up"]);
    expect(app.value(INPUT)).toBe("");
    await app.hover("id:answer");
    await app.waitUntil(() => app.value(INPUT) === "Older prompt");
    await app.keyboard.press("down");
    await app.waitUntil(() => app.value(INPUT) === "Newest prompt");
  });

  test("ArrowDown takes an early ArrowUp back", async () => {
    const app = await pressedEarly(["up", "up", "down"]);
    await app.hover("id:answer");
    await app.waitUntil(() => app.value(INPUT) === "Newest prompt");
  });

  test("an early ArrowUp waits for a newer prompt than the ones this browser knows", async () => {
    const app = await pressedEarly(["up"], "late-partial");
    expect(app.value(INPUT)).toBe("");
    await app.hover("id:answer");
    await app.waitUntil(() => app.value(INPUT) === "Newest prompt");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Older prompt");
  });

  test("an early ArrowUp is forgotten once something was typed, even when it was erased", async () => {
    const app = await pressedEarly(["up", "x", "backspace"]);
    await app.hover("id:answer");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Newest prompt");
    await app.keyboard.press("down");
    await app.waitUntil(() => app.value(INPUT) === "");
  });

  test("an early ArrowUp does not recall a prompt in the chat opened after it", async () => {
    const app = await pressedEarly(["up"]);
    await app.hover("id:other-chat");
    await app.waitFor("text:ses-2");
    await app.hover("id:answer");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Newest prompt");
    await app.keyboard.press("down");
    await app.waitUntil(() => app.value(INPUT) === "");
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
    await app.waitFor(`${HISTORY}-row-0`);
    await app.press(`${HISTORY}-row-0`);
    await app.waitUntil(() => app.count(PANEL) === 0);
    expect(app.value(INPUT)).toBe("Read the retry helper");
  });

  test("closing the search gives the composer the focus back", async () => {
    const app = await openComposer();
    await app.waitFor(INPUT);
    await app.type(INPUT, "");
    await app.keyboard.press("mod+up");
    await app.waitFor(`${HISTORY}-close`);
    await app.press(`${HISTORY}-close`);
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
    await app.waitFor(MENTIONS);
    await app.keyboard.press("mod+up");
    expect(app.count(PANEL)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(MENTIONS) === 0);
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
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.value(INPUT)?.startsWith("log line 0") === true);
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
