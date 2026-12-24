import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/parts-user-context-part/react.dark.layout.json";
import reactLight from "../../units/parts-user-context-part/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "parts-user-context-part";

describe("UserContextPart", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme }, { opener: "true" });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (!node.text || texts.includes(node.text)) continue;
      // A quote without a caption says its summary to assistive tech only, in React as hidden text and here as its name.
      // A collapsed card is one button, so there the summary is the card's name and the quote says the rest.
      const name = app.accessibility(`id:${node.testID}`)?.name;
      const card = app.accessibility(`id:${node.testID.replace(/-quote$/, "")}`)?.name;
      expect([name, `${card}: ${name}`]).toContain(node.text);
    }
  });

  test("a code comment names its file and line range", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain(t("chat.message.context.codeComment", { file: "reconnect.ts", start: 12, end: 15 }));
    expect(texts).toContain(t("chat.message.context.codeCommentLine", { file: "reconnect.ts", line: 7 }));
    expect(texts).toContain(t("chat.message.context.codeCommentFile", { file: "reconnect.ts" }));
  });

  test("a terminal, a browser note, a review comment, a failed check and a file quote each read as React's summary", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain(t("chat.message.terminalContext", { terminal: "zsh", start: 40, end: 42 }));
    expect(texts).toContain(t("chat.message.context.browserAnnotation", { page: "http://localhost:5173/settings" }));
    expect(texts).toContain(t("chat.message.context.fileQuote", { file: "README.md" }));
    expect(texts).toContain("Save changes");
    expect(texts).toContain("The button is clipped");
  });

  test("a collapsed card is a button that expands once", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-collapsed`)?.role).toBe("button");
    await app.press(`id:${P}-collapsed`);
    expect(probeCount(app, `${P}-collapsed:expand`)).toBe(1);
    expect(probeCount(app, `${P}-code-comment:expand`)).toBe(0);
  });

  test("pressing a quote with a body expands it past four lines and back", async () => {
    const app = await openUnit(P);
    const body = `id:${P}-chat-quote-body`;
    const clamped = app.layout(body)?.height ?? 0;
    expect(app.accessibility(`id:${P}-chat-quote-quote`)?.role).toBe("button");
    await app.press(`id:${P}-chat-quote-quote`);
    await app.waitUntil(() => (app.layout(body)?.height ?? 0) > clamped);
    await app.press(`id:${P}-chat-quote-quote`);
    await app.waitUntil(() => (app.layout(body)?.height ?? 0) === clamped);
  });

  test("a quote without a body is no button", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-whole-file-quote`)?.role ?? null).not.toBe("button");
  });

  test("the open-source button opens the comment's file once", async () => {
    const app = await openUnit(P, {}, { opener: "true" });
    const button = app.accessibility(`id:${P}-code-comment-open-source`);
    expect({ role: button?.role, name: button?.name }).toEqual({ role: "button", name: t("chat.toolPart.openFile") });
    await app.press(`id:${P}-code-comment-open-source`);
    expect(probeCount(app, `${P}-code-comment:open:packages/ui/src/sync/reconnect.ts:12`)).toBe(1);
    expect(app.count(`id:${P}-collapsed-open-source`)).toBe(0);
  });

  test("a chat quote with a source reveals it instead of expanding", async () => {
    const app = await openUnit(P, {}, { highlights: "true" });
    await app.press(`id:${P}-chat-quote-quote`);
    expect(probeCount(app, `${P}-chat-quote:reveal:msg_1`)).toBe(1);
  });

  test("a collapsed chat quote shows its first line and is named by its summary", async () => {
    const app = await openUnit(P);
    const node = app.accessibility(`id:${P}-chat-quote-collapsed`);
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("chat.message.context.chatQuote") });
    expect(app.texts()).toContain("Line 1 of a long quoted answer that keeps going.");
    await app.press(`id:${P}-chat-quote-collapsed`);
    expect(probeCount(app, `${P}-chat-quote-collapsed:expand`)).toBe(1);
  });

  test("a file quote with lines names the range, and a browser note keeps the typed comment over the page's", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain(t("chat.message.context.codeComment", { file: "INSTALL.md", start: 4, end: 9 }));
    expect(texts).toContain("Seen on a narrow window.");
    expect(texts).not.toContain("The header overlaps the sidebar");
  });

  test("a session reference draws no card", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-hidden-session`)).toBe(0);
    expect(app.texts()).not.toContain("Earlier work");
  });

  test("Tab reaches the first quote with a body and Space expands it", async () => {
    const app = await openUnit(P);
    // Its four lines fit the collapsed quote, so only the state tells them apart.
    const quote = `id:${P}-code-comment-quote`;
    expect(app.accessibility(quote)?.expanded).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitUntil(() => app.accessibility(quote)?.expanded === true);
  });
});
