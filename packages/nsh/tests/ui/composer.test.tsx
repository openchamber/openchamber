import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SENT_KEY } from "../../harness/fixtures/composer";
import { headless, openUnit } from "../helpers/open-unit";
import reactLight from "../../units/composer/react.light.tree.json";

type Sent = { text: string; attachments: { filename: string; mimeType: string; source: string; size: number }[] };

const INPUT = "id:composer-input";

const sent = (app: App): Sent[] => JSON.parse(app.storage()[SENT_KEY] ?? "[]");

/** A pasted image's name: the file's headless. macOS names clipboard image data
 * `image.png`, which the composer, as React's does, turns into `image-1.png`. */
const imageName = (app: App, nth = 1) =>
  headless(app) ? (nth === 1 ? "shot.png" : `shot-${nth}.png`) : `image-${nth}.png`;

type RefNode = { role?: string; name?: string; bounds: number[]; testID?: string; parent?: number | null };

/** A React node's box relative to the composer's form, which the crop's root is. */
function reactBox(match: (node: RefNode) => boolean): number[] {
  // SAFETY: the file is the reference stand's tree of the composer, whose nodes carry these fields (scripts/reference/DOCUMENTATION.md, *The tree*).
  const nodes = reactLight.nodes as RefNode[];
  const [ox, oy] = nodes[0].bounds;
  const node = nodes.find(match);
  if (!node) throw new Error("no such React node");
  return [node.bounds[0] - ox, node.bounds[1] - oy, node.bounds[2], node.bounds[3]];
}

describe("Composer", () => {
  test("the default placeholder fits the composer width", async () => {
    const narrow = await openUnit("composer", { width: 320 });
    await narrow.waitFor("label:Plan, build, or ask");
    const wide = await openUnit("composer", { width: 806 });
    expect(wide.accessibility(INPUT)?.name).toBe("Plan, build, or ask. @ to mention, $ for skills, / for commands");
  });

  test("only the field itself draws its placeholder, so no second one stays over the first letters", async () => {
    const app = await openUnit("composer", { width: 806 });
    expect(app.count("text:Plan, build, or ask. @ to mention, $ for skills, / for commands")).toBe(1);
    expect(app.texts()).not.toContain("Plan, build, or ask. @ to mention, $ for skills, / for commands");
  });

  test("the editor inside the shared composer form reserves the desktop minimum height", async () => {
    const app = await openUnit("composer", { width: 806 }, { bare: "true" });
    expect(app.layout("id:chat-input")?.height).toBe(52);
  });

  test("the box, the editor and the footer controls sit where React has them", async () => {
    const app = await openUnit("composer", { width: 806, height: 112 });
    const form = app.layout("id:fixture")!;
    const box = (selector: string) => {
      const l = app.layout(selector)!;
      return [l.x - form.x, l.y - (form.y + form.height - 112), l.width, l.height].map((v) => Math.round(v * 10) / 10);
    };
    expect(box("id:composer-box")).toEqual(reactBox((n) => n.parent === 1 && n.bounds[2] === 720));
    expect(box("id:chat-input")).toEqual(reactBox((n) => n.testID === "chat-input"));
    expect(box("id:attach")).toEqual(reactBox((n) => n.name === "Add attachment"));
    expect(box("id:dictation")).toEqual(reactBox((n) => n.name === "Start dictation"));
    expect(box("id:send")).toEqual(reactBox((n) => n.name === "Send message" && n.role === "button"));
    const text = reactBox((n) => n.role === "textbox");
    const input = box(INPUT);
    expect([input[0], input[1], input[3]]).toEqual([text[0] + 1, text[1], text[3]]);
  });

  test("Enter sends the text and empties the composer", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "Fix the retry loop");
    await app.keyboard.press("enter");
    expect(sent(app).map((m) => m.text)).toEqual(["Fix the retry loop"]);
    expect(app.value(INPUT)).toBe("");
  });

  test("a send the host refuses leaves the editor intact", async () => {
    const app = await openUnit("composer", {}, { rejectSend: "1" });
    await app.type(INPUT, "Keep this draft");
    await app.keyboard.press("enter");
    expect(sent(app)).toEqual([]);
    expect(app.value(INPUT)).toBe("Keep this draft");
  });

  test("a photo attached while the composer shows no input, as in the phone's closed composer, stays in the draft", async () => {
    const app = await openUnit("composer", {}, { withoutInput: "1" });
    await app.host.send("composer.attachPhoto", null);
    await app.host.send("composer.showInput", null);
    await app.waitUntil(() => (app.value(INPUT) ?? "").includes("photo"));
    await app.press("id:send");
    await app.waitUntil(() => sent(app).length === 1);
    expect(sent(app)[0].attachments.map((file) => file.mimeType)).toEqual(["image/png"]);
  });

  for (const [how, put] of [
    ["restored with its text selected", (app: App) => app.host.send("composer.restoreSelected", "fix the login")],
    ["put there by the app", (app: App) => app.host.send("composer.fill", "fix the login")],
  ] as const) {
    test(`a photo attached while no input is shown goes after a draft ${how}`, async () => {
      const app = await openUnit("composer", {}, { withoutInput: "1" });
      await put(app);
      await app.host.send("composer.attachPhoto", null);
      await app.host.send("composer.showInput", null);
      await app.waitUntil(() => (app.value(INPUT) ?? "").includes("photo"));
      expect(app.value(INPUT)?.trim()).toBe("fix the login [photo.png]");
    });
  }

  test("a size warning from the previous draft does not appear after Send", async () => {
    const oldFile = { status: "tooLarge", name: "old-draft.bin", type: "application/octet-stream", size: 21 * 1024 * 1024, file: null };
    let finishOldPick: (() => void) | undefined;
    let started!: () => void;
    const picking = new Promise<void>((resolve) => { started = resolve; });
    const app = await openUnit("composer", {
      modules: { nsh: { "Picker.pickFiles": () => {
        if (finishOldPick) return [{ ...oldFile, name: "current-draft.bin" }];
        return new Promise((resolve) => {
          finishOldPick = () => resolve([oldFile]);
          started();
        });
      } } },
    });
    await app.type(INPUT, "Send the original draft");
    const press = app.press("id:attach");
    await picking;
    await app.press("id:send");
    await app.waitUntil(() => sent(app).length === 1);
    finishOldPick?.();
    await press;
    await app.wait(0);
    expect(app.texts().some((text) => text.includes("old-draft.bin"))).toBe(false);
    await app.press("id:attach");
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("current-draft.bin is too large to attach")));
    expect(sent(app).map((message) => message.text)).toEqual(["Send the original draft"]);
    expect(app.value(INPUT)).toBe("");
    expect(app.texts().some((text) => text.includes("old-draft.bin"))).toBe(false);
  });

  test("Shift+Enter and Option+Enter add a line, Cmd+Enter sends", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "one");
    await app.keyboard.press("shift+enter");
    await app.type(INPUT, "two");
    await app.keyboard.press("alt+enter");
    await app.type(INPUT, "three");
    expect(app.value(INPUT)).toBe("one\ntwo\nthree");
    expect(sent(app)).toEqual([]);
    await app.keyboard.press("mod+enter");
    expect(sent(app).map((m) => m.text)).toEqual(["one\ntwo\nthree"]);
  });

  test("an empty composer sends nothing and its send button is disabled", async () => {
    const app = await openUnit("composer");
    await app.keyboard.press("enter");
    expect(sent(app)).toEqual([]);
    expect(app.enabled("id:send")).toBe(false);
    await app.type(INPUT, "x");
    expect(app.enabled("id:send")).toBe(true);
  });

  test("grows line by line up to eight lines, then stays and scrolls", async () => {
    const app = await openUnit("composer");
    const one = app.layout(INPUT)!.height;
    expect(one).toBe(21);
    for (let line = 2; line <= 12; line += 1) {
      await app.keyboard.press("shift+enter");
      await app.type(INPUT, `line ${line}`);
      expect({ line, height: app.layout(INPUT)!.height }).toEqual({ line, height: Math.min(line, 8) * 21 });
    }
  });

  test("@ opens file suggestions at the caret and Enter picks the highlighted one", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "look at @retr");
    expect(app.shows("id:suggestions")).toBe(true);
    expect(app.texts()).toContain("retry.ts");
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(app.shows("id:suggestions")).toBe(false);
    expect(sent(app)).toEqual([]);
    if (headless(app)) return;
  });

  test("the suggestions sit above the caret", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "@src");
    const list = app.layout("id:suggestions")!;
    const input = app.layout(INPUT)!;
    expect(list.y + list.height).toBeLessThanOrEqual(input.y);
    expect(Math.abs(list.x - input.x)).toBeLessThan(40);
  });

  test("/ at the start opens commands, Tab completes, Escape closes", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "/re");
    expect(app.texts()).toContain("/review");
    expect(app.texts()).toContain("/redo");
    await app.keyboard.press("escape");
    expect(app.shows("id:suggestions")).toBe(false);
    await app.type(INPUT, "v");
    expect(app.shows("id:suggestions")).toBe(true);
    await app.keyboard.press("tab");
    expect(app.shows("id:suggestions")).toBe(false);
    if (headless(app)) return;
    expect(app.value(INPUT)).toBe("/review ");
  });

  test("a narrower query highlights its best match again", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "/");
    for (let step = 0; step < 5; step += 1) await app.keyboard.press("down");
    await app.type(INPUT, "rev");
    expect(app.accessibility("id:suggestion-review")?.selected).toBe(true);
    await app.keyboard.press("enter");
    expect(app.shows("id:suggestions")).toBe(false);
    expect(sent(app)).toEqual([]);
    if (headless(app)) return;
    expect(app.value(INPUT)).toBe("/review ");
  });

  test("a / later in the text opens nothing", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "see a/b");
    expect(app.shows("id:suggestions")).toBe(false);
  });

  test("restoring a failed draft puts its chip back and sends the same file", async () => {
    const app = await openUnit("composer");
    await app.host.send("composer.restore", {
      text: "still here [note.txt]",
      attachments: [{ id: 7, filename: "note.txt", mimeType: "text/plain", size: 5, source: "large-paste", text: "hello" }],
    });
    await app.waitUntil(() => app.value(INPUT) === "still here [note.txt]");
    await app.press("id:send");
    expect(sent(app)).toEqual([{ text: "still here [note.txt]", attachments: [{ filename: "note.txt", mimeType: "text/plain", source: "large-paste", size: 5 }] }]);
    expect(app.value(INPUT)).toBe("");
  });

  test("a pasted image becomes an attachment cited in the text and goes with the send", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "what is this");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    const name = imageName(app);
    expect(app.value(INPUT)).toBe(`what is this [${name}]`);
    await app.keyboard.press("enter");
    expect(sent(app)[0].attachments.map((a) => [a.filename, a.mimeType])).toEqual([[name, "image/png"]]);
  });

  test("two images with one name get distinct citations", async () => {
    const app = await openUnit("composer");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    expect(app.value(INPUT)).toBe(`[${imageName(app)}] [${imageName(app, 2)}]`);
  });

  test("short pasted text goes in as text", async () => {
    const app = await openUnit("composer");
    await app.paste(INPUT, { text: "hello there" });
    expect(app.value(INPUT)).toBe("hello there");
    expect(app.shows("id:paste-offer")).toBe(false);
  });

  test("a formatted paste goes in as Markdown, and one without formatting as its plain text", async () => {
    const app = await openUnit("composer");
    await app.paste(INPUT, { text: "Plan\nfirst\nsecond", html: "<h2>Plan</h2><ul><li><b>first</b></li><li>second</li></ul>" });
    expect(app.value(INPUT)).toBe("## Plan\n\n- **first**\n- second");
    await app.paste(INPUT, { text: " tail", html: "<span> tail</span>" });
    expect(app.value(INPUT)).toBe("## Plan\n\n- **first**\n- second tail");
  });

  test("code copied with its colours stays plain", async () => {
    const app = await openUnit("composer");
    const html = "<div style=\"font-family: Menlo, monospace; white-space: pre;\"><span style=\"font-weight: bold\">const</span> a = 1;</div>";
    await app.paste(INPUT, { text: "const a = 1;", html });
    expect(app.value(INPUT)).toBe("const a = 1;");
  });

  test("a text-only composer keeps a long paste in the text", async () => {
    const app = await openUnit("composer", {}, { textOnly: "1" });
    const long = Array.from({ length: 40 }, (_, i) => `log line ${i}`).join("\n");
    await app.paste(INPUT, { text: long });
    expect(app.value(INPUT)).toBe(long);
    expect(app.shows("id:paste-offer")).toBe(false);
    expect(app.shows("id:attach")).toBe(false);
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    expect(app.value(INPUT)).toBe(long);
    await app.keyboard.press("enter");
    expect(sent(app).map((m) => m.text)).toEqual([long]);
    expect(sent(app)[0].attachments).toEqual([]);
  });

  test("a long paste waits for a choice and can become an attachment", async () => {
    const app = await openUnit("composer");
    const long = Array.from({ length: 40 }, (_, i) => `log line ${i}`).join("\n");
    await app.type(INPUT, "see ");
    await app.paste(INPUT, { text: long });
    expect(app.value(INPUT)).toBe("see ");
    expect(app.shows("id:paste-offer")).toBe(true);
    await app.press("id:paste-offer-attach");
    expect(app.value(INPUT)).toBe("see [pasted-context-1.txt]");
    await app.keyboard.press("enter");
    expect(sent(app)[0].attachments.map((a) => [a.filename, a.source, a.size])).toEqual([
      ["pasted-context-1.txt", "large-paste", long.length],
    ]);
  });

  test("a long paste that starts like the text after the caret is still offered as a file", async () => {
    const app = await openUnit("composer");
    if (headless(app)) return;
    await app.type(INPUT, "prefix suffix");
    await app.keyboard.press("mod+up");
    const long = `prefix ${"x".repeat(2500)}`;
    await app.paste(INPUT, { text: long });
    expect(app.value(INPUT)).toBe("prefix suffix");
    await app.press("id:paste-offer-attach");
    expect(app.value(INPUT)).toBe("[pasted-context-1.txt]prefix suffix");
  });

  test("typing after a long paste drops the offer", async () => {
    const app = await openUnit("composer");
    await app.paste(INPUT, { text: "x".repeat(2500) });
    expect(app.shows("id:paste-offer")).toBe(true);
    await app.keyboard.press("space");
    expect(app.shows("id:paste-offer")).toBe(false);
    expect(app.value(INPUT)).toBe(`${"x".repeat(2500)} `);
  });

  test("a dropped path the platform cannot read leaves no chip and says so", async () => {
    const app = await openUnit("composer");
    await app.dropFiles("id:composer-box", ["file:///no/such/file.png"]);
    await app.waitUntil(() => app.texts().includes("Failed to attach file.png"));
    expect(app.value(INPUT)).toBe("");
  });

  test("the attach button picks files and cites them", async () => {
    const app = await openUnit("composer");
    if (!headless(app)) return;
    app.onPick(() => [{ name: "notes.txt", type: "text/plain", data: new TextEncoder().encode("hello") }]);
    await app.press("id:attach");
    await app.waitUntil(() => app.value(INPUT) === "[notes.txt]");
    expect(app.picks().map((p) => p.kind)).toEqual(["files"]);
  });

  test("a picture and a text file picked together are cited with a space between them", async () => {
    const app = await openUnit("composer");
    if (!headless(app)) return;
    app.onPick(() => [
      { name: "shot.png", type: "image/png", data: new Uint8Array([137, 80, 78, 71]) },
      { name: "notes.txt", type: "text/plain", data: new TextEncoder().encode("hello") },
    ]);
    await app.type(INPUT, "see");
    await app.press("id:attach");
    await app.waitUntil(() => app.value(INPUT)?.includes("notes.txt") === true && app.value(INPUT)?.includes("shot.png") === true);
    expect(app.value(INPUT)).toBe("see [shot.png] [notes.txt]");
  });

  test("a key typed while a footer button has the focus goes into the composer", async () => {
    const app = await openUnit("composer");
    if (headless(app)) return;
    await app.type(INPUT, "draft");
    await app.keyboard.press("tab");
    expect(app.accessibility("id:attach")).not.toBe(null);
    await app.keyboard.press("s");
    expect(app.value(INPUT)).toBe("drafts");
  });

  test("dictation inserts at the caret", async () => {
    const app = await openUnit("composer");
    await app.type(INPUT, "start ");
    await app.press("id:dictation");
    expect(app.accessibility("id:dictation")?.pressed).toBe("true");
    await app.host.send("dictation.hear", "spoken words");
    expect(app.value(INPUT)).toBe("start spoken words");
  });

  test("RTL and mixed text stay as typed", async () => {
    const app = await openUnit("composer");
    const text = "שלום עולם fix retry.ts ثم أرسل";
    await app.type(INPUT, text);
    expect(app.value(INPUT)).toBe(text);
    await app.keyboard.press("enter");
    expect(sent(app)[0].text).toBe(text);
  });

  test("a 50k prompt types and sends whole", async () => {
    const app = await openUnit("composer");
    const big = "lorem ipsum dolor sit amet ".repeat(1900).slice(0, 50_000);
    await app.host.send("composer.fill", big);
    expect(app.value(INPUT)?.length).toBe(50_000);
    expect(app.layout(INPUT)!.height).toBe(8 * 21);
    await app.type(INPUT, "!");
    await app.keyboard.press("enter");
    expect(sent(app)[0].text.length).toBe(50_001);
  });
});
