import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { DECORATIONS_KEY, DRAFT_KEY, SENT_KEY } from "../../harness/fixtures/composer";
import { headless, openUnit } from "../helpers/open-unit";

type Decoration = {
  start: number;
  end: number;
  label?: string;
  atomic?: boolean;
  color?: string;
  backgroundColor?: string;
  fontWeight?: number;
  fontStyle?: string;
  ltr?: boolean;
};

const INPUT = "id:composer-input";

const open = () => openUnit("composer", {}, { decorations: "record" });
const decorations = (app: App): Decoration[] => JSON.parse(app.storage()[DECORATIONS_KEY] ?? "[]");
const chips = (app: App) => decorations(app).filter((d) => d.atomic);
const sent = (app: App): string[] => JSON.parse(app.storage()[SENT_KEY] ?? "[]").map((m: { text: string }) => m.text);
const textOf = (app: App, d: Decoration) => (app.value(INPUT) ?? "").slice(d.start, d.end);

describe("Composer language", () => {
  test("code, strong, emphasis and links get the React composer's styles", async () => {
    const app = await open();
    await app.type(INPUT, "run `cargo test` **now** and *then* see [docs](https://x.dev)");
    const list = decorations(app);
    const at = (text: string) => list.find((d) => textOf(app, d) === text);
    expect(at("`cargo test`")?.backgroundColor).toBeDefined();
    expect(at("now")?.fontWeight).toBe(600);
    expect(at("then")?.fontStyle).toBe("italic");
    expect(at("docs")?.color).toBeDefined();
    expect(chips(app)).toEqual([]);
  });

  test("appending punctuation to a plain draft can start a numbered list", async () => {
    const app = await open();
    await app.type(INPUT, " 1");
    expect(decorations(app)).toEqual([]);
    await app.type(INPUT, ". item");
    expect(decorations(app).find((range) => textOf(app, range) === "1.")?.color).toBeDefined();
  });

  test("a known skill and snippet typed out become chips once the token ends", async () => {
    const app = await open();
    await app.type(INPUT, "Use $openchamber-extensions");
    expect(chips(app)).toEqual([]);
    await app.type(INPUT, " and #review ");
    expect(chips(app).map((d) => d.label)).toEqual(["openchamber-extensions", "review"]);
  });

  test("a pasted image is a chip named by its file", async () => {
    const app = await open();
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    const name = headless(app) ? "shot.png" : "image-1.png";
    expect(chips(app).map((d) => [d.label, textOf(app, d)])).toEqual([[name, `[${name}]`]]);
  });

  test("a chip reads the way its line does, and code left to right", async () => {
    const app = await open();
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.type(INPUT, " راجع `src/dates.ts` مع #review ");
    expect(chips(app).map((d) => d.ltr)).toEqual([undefined, undefined]);
    expect(decorations(app).find((d) => textOf(app, d) === "`src/dates.ts`")?.ltr).toBe(true);
  });

  test("$, # and : open their lists", async () => {
    const app = await open();
    await app.type(INPUT, "Use $opencham");
    expect(app.shows("id:suggestion-skill:openchamber-extensions")).toBe(true);
    await app.keyboard.press("escape");
    await app.type(INPUT, " #rev");
    expect(app.shows("id:suggestion-snippet:review")).toBe(true);
    await app.keyboard.press("escape");
    await app.type(INPUT, " :smil");
    expect(app.shows("id:suggestion-emoji:😃")).toBe(true);
  });

  test("@ lists agents, files and sessions by title", async () => {
    const app = await open();
    await app.type(INPUT, "@b");
    expect(app.shows("id:suggestion-agent:build")).toBe(true);
    await app.keyboard.press("escape");
    await app.type(INPUT, " @cache");
    expect(app.shows("id:suggestion-session:ses_cachelayer2")).toBe(true);
  });

  test("Up in an empty composer recalls sent prompts, Down walks back to empty", async () => {
    const app = await openUnit("composer", {}, { recordDraft: "1" });
    await app.keyboard.press("up");
    expect(app.value(INPUT)).toBe("Second prompt in history");
    expect(app.storage()[DRAFT_KEY]).toBe("Second prompt in history");
    await app.keyboard.press("up");
    expect(app.value(INPUT)).toBe("First prompt in history");
    await app.keyboard.press("down");
    expect(app.value(INPUT)).toBe("Second prompt in history");
    await app.keyboard.press("down");
    expect(app.value(INPUT)).toBe("");
    expect(app.storage()[DRAFT_KEY]).toBe("");
  });

  test("a sent prompt is the next one Up recalls", async () => {
    const app = await open();
    await app.type(INPUT, "fresh one");
    await app.keyboard.press("enter");
    await app.keyboard.press("up");
    expect(app.value(INPUT)).toBe("fresh one");
  });

  test("recalling and resending a prompt preserves its attachment", async () => {
    const app = await open();
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.keyboard.press("enter");
    const first = JSON.parse(app.storage()[SENT_KEY] ?? "[]");
    expect(first[0].attachments).toHaveLength(1);
    await app.keyboard.press("up");
    expect(chips(app).map((chip) => chip.label)).toEqual([first[0].attachments[0].filename]);
    await app.keyboard.press("enter");
    expect(JSON.parse(app.storage()[SENT_KEY] ?? "[]")).toEqual([first[0], first[0]]);
  });

  test("the expanded editor fills the column, Enter breaks lines, Cmd+Enter sends, Escape folds it", async () => {
    const app = await open();
    await app.type(INPUT, "draft");
    const before = app.layout("id:composer-box")!.height;
    await app.keyboard.press("mod+shift+e");
    expect(app.accessibility("id:composer-box")?.expanded).toBe(true);
    expect(app.layout("id:composer-box")!.height).toBeGreaterThan(before * 3);
    await app.keyboard.press("enter");
    await app.type(INPUT, "second line");
    expect(sent(app)).toEqual([]);
    expect(app.value(INPUT)).toBe("draft\nsecond line");
    await app.keyboard.press("escape");
    expect(app.layout("id:composer-box")!.height).toBeLessThan(before * 2);
    await app.keyboard.press("mod+shift+e");
    await app.keyboard.press("mod+enter");
    expect(sent(app)).toEqual(["draft\nsecond line"]);
    expect(app.accessibility("id:composer-box")?.expanded).toBe(false);
  });
});

describe("Composer chips (macOS)", () => {
  test("a picked file mention is one chip the caret steps over", async () => {
    const app = await open();
    if (headless(app)) return;
    await app.type(INPUT, "look at @retr");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("look at @src/api/retry.ts ");
    await app.waitUntil(() => chips(app).length === 1);
    expect(chips(app)[0].label).toBe("retry.ts");
    await app.keyboard.press("left");
    await app.keyboard.press("left");
    await app.type(INPUT, "X");
    expect(app.value(INPUT)).toBe("look at X@src/api/retry.ts ");
  });

  test("Backspace after a chip takes all of it, undo brings it back", async () => {
    const app = await open();
    if (headless(app)) return;
    await app.type(INPUT, "see @retr");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitUntil(() => chips(app).length === 1);
    await app.keyboard.press("left");
    await app.keyboard.press("backspace");
    expect(app.value(INPUT)).toBe("see  ");
    await app.keyboard.press("mod+z");
    await app.waitUntil(() => app.value(INPUT) === "see @src/api/retry.ts ");
    await app.waitUntil(() => chips(app).length === 1);
  });

  test("a picked session is a chip with its title", async () => {
    const app = await open();
    if (headless(app)) return;
    await app.type(INPUT, "like @retry");
    await app.waitFor("id:suggestion-session:ses_retryfix01");
    await app.press("id:suggestion-session:ses_retryfix01");
    expect(app.value(INPUT)).toBe("like openchamber://session/ses_retryfix01 ");
    await app.waitUntil(() => chips(app).some((d) => d.label === "Retry fix"));
  });

  test("an emoji and a skill picked from their lists", async () => {
    const app = await open();
    if (headless(app)) return;
    await app.type(INPUT, "hi :smil");
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("hi 😃 ");
    await app.type(INPUT, "Use $opencham");
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("hi 😃 Use $openchamber-extensions ");
    await app.waitUntil(() => chips(app).some((d) => d.label === "openchamber-extensions"));
  });
});
