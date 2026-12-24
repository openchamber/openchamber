import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mobileCommentComposerStates } from "../../src/ui/mobile-comment-composer.states";
import reactDark from "../../units/mobile-comment-composer/react.dark.layout.json";
import reactLight from "../../units/mobile-comment-composer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

const NEW = "mobile-comment-composer-new";
const EDITING = "mobile-comment-composer-editing";
const RTL = "mobile-comment-composer-rtl";

describe("MobileCommentComposer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-comment-composer", { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("mobile-comment-composer-")) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-comment-composer");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      if (node.testID.endsWith("-input")) expect({ id: node.testID, value: app.value(`id:${node.testID}`) }).toEqual({ id: node.testID, value: node.text });
      else expect(texts).toContain(node.text);
    }
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the attach button keeps React's fill under the pointer, ${scheme}`, async () => {
      const app = await openUnit("mobile-comment-composer", { colorScheme: scheme });
      await expectHoverFill(app, react, `${NEW}-primary`);
    });
  }

  test("the quote preview is trimmed", async () => {
    const app = await openUnit("mobile-comment-composer");
    expect(app.texts()).toContain("Cache the parsed config");
  });

  test("a new comment closes and attaches, each once", async () => {
    const app = await openUnit("mobile-comment-composer");
    const close = app.accessibility(`id:${NEW}-close`);
    const primary = app.accessibility(`id:${NEW}-primary`);
    expect({ close: close?.name, primary: primary?.name }).toEqual({
      close: t("mobile.surface.closeAria"),
      primary: t("chat.textSelection.comment.attach"),
    });
    await app.press(`id:${NEW}-close`);
    await app.press(`id:${NEW}-primary`);
    expect(probeCount(app, `${NEW}:cancel`)).toBe(1);
    expect(probeCount(app, `${NEW}:attach`)).toBe(1);
  });

  test("editing a comment offers cancel edit and save", async () => {
    const app = await openUnit("mobile-comment-composer");
    expect(app.accessibility(`id:${EDITING}-close`)?.name).toBe(t("chat.chatInput.contextPreview.cancelEdit"));
    expect(app.accessibility(`id:${EDITING}-primary`)?.name).toBe(t("chat.textSelection.comment.save"));
    await app.press(`id:${EDITING}-primary`);
    expect(probeCount(app, `${EDITING}:attach`)).toBe(1);
    expect(probeCount(app, `${NEW}:attach`)).toBe(0);
  });

  test("with Return sending, Enter in the focused editor attaches the comment", async () => {
    const app = await openUnit("mobile-comment-composer", {}, { returnKeySends: "true" });
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${RTL}:attach`) === 1);
  });

  test("with Return not sending, Enter attaches nothing and Ctrl+Enter attaches once", async () => {
    const app = await openUnit("mobile-comment-composer");
    await app.keyboard.press("return");
    expect(probeCount(app, `${RTL}:attach`)).toBe(0);
    await app.keyboard.press("ctrl+return");
    await app.waitUntil(() => probeCount(app, `${RTL}:attach`) === 1);
  });

  test("with Return sending, Shift+Enter and Alt+Enter leave the newline to the editor and attach nothing", async () => {
    const app = await openUnit("mobile-comment-composer", {}, { returnKeySends: "true" });
    await app.keyboard.press("shift+return");
    await app.keyboard.press("alt+return");
    expect(probeCount(app, `${RTL}:attach`)).toBe(0);
  });

  test("with Return not sending, the platform's command Enter attaches once", async () => {
    const app = await openUnit("mobile-comment-composer");
    await app.keyboard.press("mod+return");
    await app.waitUntil(() => probeCount(app, `${RTL}:attach`) === 1);
    expect(probeCount(app, `${NEW}:attach`)).toBe(0);
  });

  for (const returnKeySends of ["true", "false"]) {
    test(`the attach button attaches once with Return sending ${returnKeySends}`, async () => {
      const app = await openUnit("mobile-comment-composer", {}, { returnKeySends });
      await app.press(`id:${NEW}-primary`);
      expect(probeCount(app, `${NEW}:attach`)).toBe(1);
    });
  }

  test("typing reports the whole text to the owner", async () => {
    const app = await openUnit("mobile-comment-composer");
    await app.type(`id:${NEW}-input`, "Retry");
    await app.waitUntil(() => probeCount(app, `${NEW}:text:Retry`) === 1);
  });

  test("every frame draws its composer", async () => {
    const app = await openUnit("mobile-comment-composer");
    for (const { id } of mobileCommentComposerStates) expect(app.shows(`id:${id}`)).toBe(true);
  });
});
