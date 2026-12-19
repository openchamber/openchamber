import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { COMPOSER_GUEST, COMPOSER_TRACKER } from "../../src/ui/composer-attachment-controls.states";
import reactDark from "../../units/composer-attachment-controls/react.dark.layout.json";
import reactLight from "../../units/composer-attachment-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "composer-attachment-controls";
const MENU = `${P}-menu`;

describe("ComposerAttachmentControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("each control is a button named as React names it", async () => {
    const app = await openUnit(P);
    const named = (id: string) => ({ role: app.accessibility(`id:${id}`)?.role, name: app.accessibility(`id:${id}`)?.name });
    expect(named(`${MENU}-add`)).toEqual({ role: "button", name: t("chat.chatInput.actions.addAttachment") });
    expect(named(`${MENU}-settings`)).toEqual({ role: "button", name: t("chat.chatInput.actions.modelAgentSettings") });
    expect(named(`${P}-vscode-attach-files`)).toEqual({ role: "button", name: t("chat.chatInput.actions.attachFiles") });
    expect(named(`${P}-mobile-add`)).toEqual({ role: "button", name: t("chat.chatInput.actions.addAttachment") });
  });

  test("files only shows the attach button and no menu or settings", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-files-only-attach-files`)).toBe(1);
    expect(app.count(`id:${P}-files-only-add`)).toBe(0);
    expect(app.count(`id:${P}-files-only-settings`)).toBe(0);
    expect(app.count(`id:${P}-no-settings-settings`)).toBe(0);
  });

  test("the VS Code button picks files once", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-vscode-attach-files`);
    expect(probeCount(app, `${P}-vscode:pickFiles`)).toBe(1);
  });

  test("the mobile button opens the sheet once instead of a menu", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-mobile-add`);
    expect(probeCount(app, `${P}-mobile:mobileSheet`)).toBe(1);
    expect(app.count(`id:${P}-mobile-item-files`)).toBe(0);
  });

  test("the settings button opens the model and agent settings once", async () => {
    const app = await openUnit(P);
    await app.press(`id:${MENU}-settings`);
    expect(probeCount(app, `${MENU}:settings`)).toBe(1);
  });

  test("the menu lists files, the repository link, trackers and extensions, and each runs its action", async () => {
    const app = await openUnit(P);
    await app.press(`id:${MENU}-add`);
    await app.waitFor(`id:${MENU}-item-files`);
    expect(probeCount(app, `${MENU}:menuOpen:true`)).toBe(1);
    const texts = app.texts();
    expect(texts).toContain(t("chat.chatInput.actions.linkRepositoryItem.pullRequest", { provider: "GitHub" }));
    expect(texts).toContain(COMPOSER_TRACKER.label);
    expect(texts).toContain(COMPOSER_GUEST.name);
    await app.press(`id:${MENU}-item-tracker-${COMPOSER_TRACKER.provider}`);
    await app.waitUntil(() => probeCount(app, `${MENU}:tracker`) === 1);
    await app.press(`id:${MENU}-add`);
    await app.waitFor(`id:${MENU}-item-files`);
    await app.press(`id:${MENU}-item-files`);
    await app.waitUntil(() => probeCount(app, `${MENU}:pickFiles`) === 1);
    expect(probeCount(app, `${MENU}:repositoryPicker`)).toBe(0);
  });

  test("Escape closes the menu", async () => {
    const app = await openUnit(P);
    await app.press(`id:${MENU}-add`);
    await app.waitFor(`id:${MENU}-item-files`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${MENU}-item-files`, { state: "gone" });
  });

  test("a pointer open leaves Attach files unhighlighted until hovered", async () => {
    const app = await openUnit(P);
    const first = `id:${MENU}-item-files`;
    await app.press(`id:${MENU}-add`);
    await app.waitFor(first);
    expect(app.viewStyle(first)?.backgroundColor ?? null).toBeNull();
    await app.hover(first);
    await app.waitUntil(() => Boolean(app.viewStyle(first)?.backgroundColor));
  });

  test("opening the attachment menu dismisses its trigger tooltip", async () => {
    const app = await openUnit(P);
    const trigger = `id:${MENU}-add`;
    const tip = `id:${MENU}-add-tooltip`;
    await app.hover(trigger);
    await app.waitFor(tip);
    await app.press(trigger);
    await app.waitFor(`id:${MENU}-item-files`);
    await app.waitFor(tip, { state: "gone" });
  });
});
