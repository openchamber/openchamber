import { describe, expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";
import { t } from "../../src/lib/i18n";

const openApp = async () => {
  const app = await open("./live-selection-app.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.waitFor("id:select");
  return app;
};
const FENCED = "```md\nthe quoted words\n```";

describe("the text selection menu on a live answer", () => {
  test("a settled selection shows React's menu, and clearing it hides the menu", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.waitFor("id:menu-pill");
    expect(app.texts()).toContain(t("chat.textSelection.actions.comment"));
    expect(app.texts()).toContain(t("chat.textSelection.actions.askOpenChamber"));

    await app.press("id:deselect");
    await app.waitUntil(() => app.count("id:menu-pill") === 0);
  });

  test("Comment attaches the selection as a chat quote to the composer on screen", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.press("id:menu-comment");
    await app.waitFor("id:menu-input-attach");
    await app.press("id:menu-input-attach");

    await app.waitUntil(() => app.texts().includes("quotes chat-quote:msg_answer:the quoted words"));
    expect(app.count("id:menu-input")).toBe(0);
  });

  test("an open comment and its highlight follow the answer when the chat scrolls", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.press("id:menu-comment");
    await app.type("id:menu-input-text-field-input", "one");
    const before = { field: app.layout("id:menu")?.y ?? 0, highlight: app.layout("id:menu-highlight-0")?.y ?? 0 };
    await app.press("id:scroll");
    expect(app.layout("id:menu")?.y).toBe(before.field + 40);
    expect(app.layout("id:menu-highlight-0")?.y).toBe(before.highlight + 40);
    expect(app.value("id:menu-input-text-field-input")).toBe("one");
  });

  for (const [button, acted] of [
    ["comment", (app: Awaited<ReturnType<typeof openApp>>) => app.count("id:menu-input") === 1],
    ["ask", (app: Awaited<ReturnType<typeof openApp>>) => app.texts().includes(`btw ${FENCED}\n\n`)],
    ["notes", (app: Awaited<ReturnType<typeof openApp>>) => probeCount(app, "note:proj_app:selection:ses_1:the quoted words") === 1],
    ["approve", (app: Awaited<ReturnType<typeof openApp>>) => app.texts().includes("quotes chat-quote:msg_answer:the quoted words")],
  ] as const) {
    test(`${button} acts when its own press clears the selection`, async () => {
      const app = await openApp();
      await app.press("id:select");
      await app.waitFor(`id:menu-${button}`);
      await app.dragAndHold(`id:menu-${button}`, { x: 0 }, { hold: 0 });
      await app.keyboard.press("f9");
      expect(app.count("id:menu-pill")).toBe(1);
      await app.drop();
      await app.waitUntil(() => acted(app));
    });
  }

  test("the Add to chat shortcut appends the selection to the composer as a fenced quote, once", async () => {
    const app = await openApp();
    await app.press("id:shortcut");
    expect(probeCount(app, "nothing")).toBe(1);

    await app.press("id:select");
    await app.waitFor("id:menu-pill");
    await app.press("id:shortcut");
    expect(probeCount(app, "added")).toBe(1);
    await app.waitUntil(() => app.texts().includes(`pending ${FENCED}`));
    await app.waitUntil(() => app.count("id:menu-pill") === 0);

    await app.press("id:shortcut");
    expect(probeCount(app, "nothing")).toBe(2);
  });

  test("Add to notes saves the selection as a note of the session's project, then closes the menu", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.waitFor("id:menu-notes");
    await app.press("id:menu-notes");
    await app.waitUntil(() => probeCount(app, "note:proj_app:selection:ses_1:the quoted words") === 1);
    await app.waitUntil(() => app.count("id:menu-pill") === 0);
  });

  test("Escape dismisses the menu while it shows", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.waitFor("id:menu-pill");
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:menu-pill") === 0);
  });

  test("Ask opens the btw composer with the selection as a fenced quote", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.press("id:menu-ask");
    await app.waitUntil(() => app.texts().includes(`btw ${FENCED}\n\n`));
  });
});
