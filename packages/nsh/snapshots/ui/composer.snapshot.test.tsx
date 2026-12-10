import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { DECORATIONS_KEY, PROBE_KEY } from "../../harness/fixtures/composer";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const INPUT = "id:composer-input";
const FORM = { width: 806, height: 112 };

async function shoot(app: App, name: string) {
  if (!headless(app)) await app.screenshot(`units/composer/macos.${name}.png`);
}

let calls = 0;

async function compose(app: App, steps: { kind: string; text: string; selStart: number; selLen: number }[]) {
  if (headless(app)) return;
  const id = ++calls;
  await app.host.send("ime.compose", { id, steps });
  await app.waitUntil(() => JSON.parse(app.storage()[PROBE_KEY] ?? "{}").id === id);
}

for (const scheme of ["light", "dark"] as const) {
  test(`composer at rest, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM });
    const box = app.layout("id:composer-box")!;
    expect([box.x, box.width, box.height]).toEqual([43, 720, 96]);
    await shoot(app, scheme);
  });

  test(`composer with a typed prompt, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM });
    await app.type(INPUT, "Fix the retry loop in retry.ts");
    await shoot(app, `typed.${scheme}`);
  });
}

test("right-to-left and mixed lines", async () => {
  const app = await openUnit("composer", { colorScheme: "light", width: 806, height: 260 });
  await app.type(INPUT, "Fix the retry loop in retry.ts");
  await app.keyboard.press("shift+enter");
  await app.type(INPUT, "שלום, תקן את retry.ts בבקשה");
  await app.keyboard.press("shift+enter");
  await app.type(INPUT, "أصلح الحلقة في retry.ts ثم أرسل");
  await app.keyboard.press("shift+enter");
  await app.type(INPUT, "Привіт, ґанок і їжак");
  await shoot(app, "rtl.light");
});

test("composer growing to its limit, with attachments and an RTL line", async () => {
  const app = await openUnit("composer", { colorScheme: "light", width: 806, height: 420 });
  await app.type(INPUT, "Compare these two screens");
  await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
  await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
  await app.keyboard.press("shift+enter");
  await app.type(INPUT, "שלום, תקן את retry.ts בבקשה");
  for (let line = 3; line <= 10; line += 1) {
    await app.keyboard.press("shift+enter");
    await app.type(INPUT, `line ${line} of a long prompt that scrolls once it passes eight lines`);
  }
  expect(app.layout(INPUT)!.height).toBe(8 * 21);
  await shoot(app, "grown.light");
});

test("mention suggestions at the caret", async () => {
  const app = await openUnit("composer", { colorScheme: "light", width: 806, height: 420 });
  await app.type(INPUT, "Look at @retr");
  await app.keyboard.press("down");
  await shoot(app, "suggestions.light");
});

test("command suggestions", async () => {
  const app = await openUnit("composer", { colorScheme: "light", width: 806, height: 420 });
  await app.type(INPUT, "/");
  await shoot(app, "commands.light");
});

test("a composition in progress", async () => {
  const app = await openUnit("composer", { colorScheme: "light", ...FORM });
  await app.type(INPUT, "日本語で ");
  await compose(app, [{ kind: "mark", text: "かんじ", selStart: 3, selLen: 0 }]);
  await shoot(app, "composing.light");
});

for (const scheme of ["light", "dark"] as const) {
  test(`chips and colors in the text, ${scheme}`, async () => {
    const app = await openUnit("composer", {
      colorScheme: scheme, ...FORM, height: 192,
    }, { history: "none", decorations: "record" });
    if (headless(app)) return;
    await app.type(INPUT, "Look at @retr");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.type(INPUT, "with $openchamber-extensions and `retry()` **now**");
    await app.keyboard.press("shift+enter");
    await app.type(INPUT, "See [docs](https://example.com) or ~src/api/retry.ts");
    await app.waitUntil(() => JSON.parse(app.storage()[DECORATIONS_KEY] ?? "[]").some(
      (range: { start: number; end: number; color?: string }) =>
        range.color && (app.value(INPUT) ?? "").slice(range.start, range.end) === "~src/api/retry.ts",
    ));
    await app.wait(120);
    await shoot(app, `chips.${scheme}`);
  });

  test(`picked file mention, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM });
    if (headless(app)) return;
    await app.type(INPUT, "Look at @retr");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await shoot(app, `reference-mention.${scheme}`);
  });

  test(`attached file, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM, height: 172 });
    if (headless(app)) return;
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitFor("id:attachment-shot.png");
    await app.type(INPUT, "read this");
    await shoot(app, `reference-attachment.${scheme}`);
  });

  test(`picked skill, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM });
    if (headless(app)) return;
    await app.type(INPUT, "Use $opencham");
    await app.keyboard.press("enter");
    await shoot(app, `reference-skill.${scheme}`);
  });

  test(`first prompt recalled, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, ...FORM });
    if (headless(app)) return;
    await app.keyboard.press("up");
    await app.keyboard.press("up");
    await shoot(app, `reference-history.${scheme}`);
  });

  test(`empty expanded editor, ${scheme}`, async () => {
    const app = await openUnit("composer", { colorScheme: scheme, width: 806, height: 852 });
    if (headless(app)) return;
    await app.keyboard.press("mod+shift+e");
    await shoot(app, `reference-expanded.${scheme}`);
  });
}

test("the expanded editor", async () => {
  const app = await openUnit("composer", { colorScheme: "light", width: 806, height: 600 });
  await app.keyboard.press("mod+shift+e");
  await app.type(INPUT, "Plan the cache layer:");
  await app.keyboard.press("enter");
  await app.type(INPUT, "1. read path");
  await app.keyboard.press("enter");
  await app.type(INPUT, "2. write path");
  await app.wait(120);
  await shoot(app, "expanded.light");
});
