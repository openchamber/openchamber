import { describe, expect, open, test } from "nsh/test";

const START = "one two\nthree (four) \"five\"\nsix seven\neight\n";

const openVim = async () => {
  const app = await open("./code-mirror-editor-vim-app.tsx", { platform: "macos", width: 1000, height: 600 });
  await app.waitFor("text:--NORMAL--");
  await app.press("label:Focus");
  return app;
};
type VimApp = Awaited<ReturnType<typeof openVim>>;

const keys = async (app: VimApp, ...list: string[]) => {
  for (const key of list) await app.keyboard.press(key);
};
const text = (app: VimApp, value: string) => app.waitFor(`text:${JSON.stringify(value)}`);
const SHIFTED = new Map([["!", "1"], ["@", "2"], ["$", "4"], ["%", "5"], ["(", "9"], [":", ";"], ["?", "/"], ["\"", "'"]]);
const keyOf = (letter: string) => {
  if (letter === " ") return "space";
  const key = SHIFTED.get(letter) ?? letter.toLowerCase();
  return key === letter ? key : `shift+${key}`;
};
const typed = (app: VimApp, letters: string) => keys(app, ...Array.from(letters, keyOf));

describe("the file editor in Vim mode", () => {
  test("operators take counts and text objects, and undo and redo follow them", async () => {
    const app = await openVim();
    await typed(app, "2dw");
    await text(app, START.slice(7));
    await typed(app, "u");
    await text(app, START);
    await keys(app, "ctrl+r");
    await text(app, START.slice(7));
    await typed(app, "ujf(di(");
    await text(app, START.replace("four", ""));
  });

  test("insert mode types natively, Escape leaves it and the dot repeats what was typed", async () => {
    const app = await openVim();
    await typed(app, "A");
    await app.waitFor("text:--INSERT--");
    await typed(app, "!?");
    await keys(app, "escape");
    await app.waitFor("text:--NORMAL--");
    await text(app, START.replace("two", "two!?"));
    await typed(app, "jj.");
    await text(app, START.replace("two", "two!?").replace("seven", "seven!?"));
  });

  test("visual line and block modes yank, delete and insert", async () => {
    const app = await openVim();
    await typed(app, "V");
    await app.waitFor("text:--VISUAL LINE--");
    await typed(app, "yP");
    await text(app, `one two\n${START}`);
    await typed(app, "u");
    await keys(app, "ctrl+v");
    await app.waitFor("text:--VISUAL BLOCK--");
    await typed(app, "jI");
    await typed(app, "-");
    await keys(app, "escape");
    await text(app, START.replace("one", "-one").replace("three", "-three"));
  });

  test("Escape leaves insert mode before it closes an open Git change, and u takes back its revert", async () => {
    const app = await openVim();
    await app.press("label:Open change");
    await app.waitFor("text:change open");
    await app.press("label:Focus");
    await typed(app, "i");
    await app.waitFor("text:--INSERT--");
    await keys(app, "escape");
    await app.waitFor("text:--NORMAL--");
    await app.waitFor("text:change open");
    await keys(app, "escape");
    await app.waitFor("text:change closed");
    await app.press("label:Open change");
    await app.press("text:Revert");
    await text(app, START.replace("six", "6"));
    await typed(app, "u");
    await text(app, START);
  });

  test("the prompt searches and substitutes", async () => {
    const app = await openVim();
    await typed(app, "/sev");
    await app.waitFor("text:/sev");
    await keys(app, "enter");
    await app.waitFor("text:1 2:4-2:4");
    await typed(app, ":%s/e/E/g");
    await keys(app, "enter");
    await text(app, START.replaceAll("e", "E"));
  });

  test("a command that fails leaves the keyboard working", async () => {
    const app = await openVim();
    await typed(app, ":sort /(/");
    await keys(app, "enter");
    await typed(app, "x");
    await text(app, START.slice(1));
  });

  for (const [label, shares] of [["Green", "first"], ["Prince", "second"]]) {
    test(`undo brings back a character whose new one shares its ${shares} half, in the mode and after it`, async () => {
      const app = await openVim();
      await app.press("label:Red");
      await text(app, "🔴 one\n");
      await app.press("label:Focus");
      await typed(app, "0");
      await app.wait(700);
      await app.press(`label:${label}`);
      await app.press("label:Focus");
      await typed(app, "u");
      await text(app, "🔴 one\n");
      await app.wait(700);
      await app.press(`label:${label}`);
      await app.press("label:Vim");
      await app.waitUntil(() => app.count("testID:vim-panel") === 0);
      await app.press("label:Focus");
      await keys(app, "mod+z");
      await text(app, "🔴 one\n");
    });
  }

  test("words typed with a pause between them are undone one by one, and x after them on its own", async () => {
    const app = await openVim();
    await typed(app, "i");
    await app.waitFor("text:--INSERT--");
    await typed(app, "red");
    await app.wait(900);
    await typed(app, "big");
    await keys(app, "escape");
    await typed(app, "x");
    await text(app, `redbi${START}`);
    await typed(app, "u");
    await text(app, `redbig${START}`);
    await typed(app, "u");
    await text(app, `red${START}`);
    await typed(app, "u");
    await text(app, START);
  });

  test("registers and macros keep what they were given", async () => {
    const app = await openVim();
    await typed(app, "\"ayyjp\"aP");
    await text(app, START.replace("\"five\"\n", "\"five\"\none two\none two\n"));
    await typed(app, "uuggqqx");
    await typed(app, "q2@q");
    await text(app, START.slice(3));
  });

  test("the user's mappings apply and follow a change", async () => {
    const app = await openVim();
    await app.press("label:Map jk");
    await app.press("label:Focus");
    await typed(app, "Q");
    await text(app, START.slice(8));
    await typed(app, "i");
    await app.waitFor("text:--INSERT--");
    await typed(app, "xjk");
    await app.waitFor("text:--NORMAL--");
    await text(app, `x${START.slice(8)}`);
    await app.press("label:Map Q");
    await app.press("label:Focus");
    await typed(app, "Q");
    await text(app, START.slice(8));
  });

  test("switching it off and on keeps the text, the caret and the undo steps", async () => {
    const app = await openVim();
    await typed(app, "dd");
    await text(app, START.slice(8));
    await app.press("label:Vim");
    await app.waitUntil(() => app.count("testID:vim-panel") === 0);
    await app.press("label:Focus");
    await typed(app, "z");
    await text(app, `z${START.slice(8)}`);
    await keys(app, "mod+z");
    await text(app, START.slice(8));
    await keys(app, "mod+z");
    await text(app, START);
    await app.press("label:Vim");
    await app.waitFor("text:--NORMAL--");
    await app.press("label:Focus");
    await keys(app, "ctrl+r");
    await text(app, START.slice(8));
  });

  test("a selection made outside turns visual mode on, and new text replaces the old under it", async () => {
    const app = await openVim();
    await app.press("label:Select one");
    await app.waitFor("text:--VISUAL--");
    await app.press("label:Focus");
    await typed(app, "d");
    await text(app, START.slice(3));
    await app.press("label:Reload");
    await app.press("label:Focus");
    await typed(app, "ggdd");
    await text(app, "second\n");
  });

  test("a read-only file moves and does not change", async () => {
    const app = await openVim();
    await app.press("label:Read only");
    await app.press("label:Focus");
    await typed(app, "jdd");
    await app.waitFor("text:1 1:0-1:0");
    await text(app, START);
  });

  test("the find shortcut opens the find bar, and the mode's label leaves a mode", async () => {
    const app = await openVim();
    await typed(app, "i");
    await app.waitFor("text:--INSERT--");
    await app.press("text:--INSERT--");
    await app.waitFor("text:--NORMAL--");
    await keys(app, "mod+f");
    await app.waitFor("label:Find");
  });

  test("Escape in the text leaves insert mode first and closes the find bar after that", async () => {
    const app = await openVim();
    await typed(app, "i");
    await app.waitFor("text:--INSERT--");
    await keys(app, "mod+f");
    await app.waitFor("label:Find");
    await app.press("label:Focus");
    await keys(app, "escape");
    await app.waitFor("text:--NORMAL--");
    expect(app.count("label:Find")).toBeGreaterThan(0);
    await keys(app, "escape");
    await app.waitUntil(() => app.count("label:Find") === 0);
  });
});
