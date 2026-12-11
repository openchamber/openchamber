import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { COMPOSITION_KEY, OS_KEY, PROBE_KEY, SENT_KEY } from "../../harness/fixtures/composer";
import { headless, openUnit } from "../helpers/open-unit";

type Step = { kind: "mark" | "commit" | "replace" | "unmark"; text: string; selStart: number; selLen: number };

const INPUT = "id:composer-input";

const mark = (text: string, selStart = text.length, selLen = 0): Step => ({ kind: "mark", text, selStart, selLen });
const commit = (text: string): Step => ({ kind: "commit", text, selStart: 0, selLen: 0 });
const replace = (text: string, selStart: number, selLen: number): Step => ({ kind: "replace", text, selStart, selLen });

const sent = (app: App): string[] => JSON.parse(app.storage()[SENT_KEY] ?? "[]").map((m: { text: string }) => m.text);
const compositions = (app: App): (string | null)[] => JSON.parse(app.storage()[COMPOSITION_KEY] ?? "[]");

let calls = 0;

const onMac = (app: App) => app.storage()[OS_KEY] === "macos";

/** Plays an input method's calls on the focused composer: on macOS all of them on its text view, elsewhere what
 * `app.compose` has, with a commit typed over what is composed. */
async function compose(app: App, steps: Step[]): Promise<void> {
  if (!onMac(app)) {
    for (const { kind, text } of steps) {
      if (kind === "mark") await app.compose(INPUT, text);
      else if (kind === "commit") await app.type(INPUT, text);
      else throw new Error(`no input method step ${kind} here`);
    }
    return;
  }
  const id = ++calls;
  await app.host.send("ime.compose", { id, steps });
  const done = () => JSON.parse(app.storage()[PROBE_KEY] ?? "{}");
  await app.waitUntil(() => done().id === id, { timeout: 5000 });
  const result = done();
  if (result.error) throw new Error(result.error);
}

/** The app, or null headless, where no input method composes in a native text view. */
async function openNative(): Promise<App | null> {
  const app = await openUnit("composer");
  return headless(app) ? null : app;
}

describe("Composer with input methods", () => {
  test("Japanese: kana compose, convert to kanji, commit", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "日本語 ");
    await compose(app, [mark("k"), mark("か"), mark("かn"), mark("かん"), mark("かんj"), mark("かんじ")]);
    expect(compositions(app).at(-1)).toBe("かんじ");
    await compose(app, [mark("漢字", 0, 2), commit("漢字")]);
    await app.waitUntil(() => app.value(INPUT) === "日本語 漢字");
    expect(compositions(app).at(-1)).toBe(null);
  });

  test("Chinese pinyin: candidates then commit", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "say ");
    await compose(app, [mark("n"), mark("ni"), mark("ni h"), mark("ni ha"), mark("ni hao"), commit("你好")]);
    await app.waitUntil(() => app.value(INPUT) === "say 你好");
    expect(compositions(app)).toContain("ni hao");
    expect(compositions(app).at(-1)).toBe(null);
  });

  test("Return during a composition commits it and sends nothing", async () => {
    const app = await openNative();
    if (!app) return;
    await compose(app, [mark("かんじ")]);
    await app.keyboard.press("enter");
    await app.waitUntil(() => compositions(app).at(-1) === null);
    expect(sent(app)).toEqual([]);
    expect(app.value(INPUT)).toBe("かんじ");
    await app.keyboard.press("enter");
    expect(sent(app)).toEqual(["かんじ"]);
  });

  test("Send while composing sends what was composed and empties the composer", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "hello ");
    await compose(app, [mark("ni hao")]);
    await app.press("id:send");
    await app.waitUntil(() => sent(app).length === 1);
    expect(sent(app)).toEqual(["hello ni hao"]);
    await app.waitUntil(() => app.value(INPUT) === "");
  });

  test("a paste while composing commits the composition, then pastes", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "say ");
    await compose(app, [mark("ni hao")]);
    await app.paste(INPUT, { text: " and more" });
    await app.waitUntil(() => app.value(INPUT) === "say ni hao and more");
    expect(compositions(app).at(-1)).toBe(null);
  });

  test("an image pasted while composing is cited after the composition", async () => {
    const app = await openNative();
    if (!app) return;
    await compose(app, [mark("かんじ")]);
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    // AppKit receives image data without a filename. The other test agents pass the fixture name.
    const filename = onMac(app) ? "image.png" : "shot.png";
    const expected = `かんじ [${filename}] `;
    await app.waitUntil(() => app.value(INPUT) === expected).catch(() => {
      throw new Error(
        `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(app.value(INPUT))}; compositions: ${JSON.stringify(compositions(app))}`,
      );
    });
    expect(app.shows(`id:attachment-${filename}`)).toBe(true);
  });

  test("Send right after a paste during a composition sends the paste too", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "say ");
    await compose(app, [mark("ni hao")]);
    await app.paste(INPUT, { text: " and more" });
    await app.press("id:send");
    await app.waitUntil(() => sent(app).length === 1);
    expect(sent(app)).toEqual(["say ni hao and more"]);
  });

  test("suggestions hide while composing and come back after", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "@retr");
    expect(app.shows("id:suggestions")).toBe(true);
    await compose(app, [mark("y")]);
    expect(app.shows("id:suggestions")).toBe(false);
    await compose(app, [commit("y")]);
    await app.waitFor("id:suggestions");
  });

  test("a dead key: ´ then e is é", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "caf");
    await compose(app, [mark("´", 1, 0), commit("é")]);
    await app.waitUntil(() => app.value(INPUT) === "café");
  });

  test("macOS: the accent menu of a held key replaces the letter", async () => {
    const app = await openNative();
    if (!app || !onMac(app)) return;
    await app.type(INPUT, "nai");
    await compose(app, [replace("ï", 2, 1)]);
    await app.waitUntil(() => app.value(INPUT) === "naï");
  });

  test("the emoji picker inserts a sequence that Backspace removes whole", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "ok ");
    await compose(app, [commit("👍🏽")]);
    await app.waitUntil(() => app.value(INPUT) === "ok 👍🏽");
    await app.keyboard.press("backspace");
    await app.waitUntil(() => app.value(INPUT) === "ok ");
  });

  test("Ukrainian letters type as they are", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "Привіт, ґанок і їжак — ще є");
    expect(app.value(INPUT)).toBe("Привіт, ґанок і їжак — ще є");
  });

  test("undo and redo step over typing and a picked suggestion", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "look at @retr");
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("look at @docs/retries.md ");
    await app.keyboard.press("mod+z");
    await app.waitUntil(() => app.value(INPUT) === "look at @retr");
    await app.keyboard.press("mod+shift+z");
    await app.waitUntil(() => app.value(INPUT) === "look at @docs/retries.md ");
  });

  test("after a send the composer keeps the focus", async () => {
    const app = await openNative();
    if (!app) return;
    await app.type(INPUT, "first");
    await app.keyboard.press("enter");
    await app.keyboard.press("x");
    expect(app.value(INPUT)).toBe("x");
  });

  test("macOS: selecting transcript text keeps the composer typing", async () => {
    const app = await openNative();
    // GTK moves focus to the selected area so its copy and selection keys reach it.
    if (!app || !onMac(app)) return;
    await app.type(INPUT, "draft");
    await app.drag("id:line-1", { x: 160, y: 0 });
    await app.keyboard.press("y");
    expect(app.value(INPUT)).toBe("drafty");
  });
});
