import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { gitIdentityEditorDialogStates } from "../../src/ui/git-identity-editor-dialog.states";
import reactDark from "../../units/git-identity-editor-dialog/react.dark.layout.json";
import reactLight from "../../units/git-identity-editor-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const EDIT = "git-identity-editor-dialog-edit";
const NEW = "git-identity-editor-dialog-new";
const GLOBAL = "git-identity-editor-dialog-global";
const SIGNING = "git-identity-editor-dialog-signing";

const field = (id: string, label: string) => `id:${id}-dialog >> label:${label}`;

async function openEditor(app: App, id: string) {
  await app.press(`id:${id}-trigger`);
  await app.waitFor(`id:${id}-dialog`);
}

describe("GitIdentityEditorDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every trigger is drawn where React draws one, with React's height, ${scheme}`, async () => {
      const app = await openUnit("git-identity-editor-dialog", { colorScheme: scheme });
      for (const { id } of gitIdentityEditorDialogStates) {
        const triggerId = `${id}-trigger`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === triggerId);
        if (!expected) throw new Error(`React layout is missing ${triggerId}`);
        expectReactBox({ id: triggerId, height: app.layout(`id:${triggerId}`)?.height }, { id: triggerId, height: expected.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an identity opens with its saved values, and Save writes the edit once", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, EDIT);
    expect(app.value(field(EDIT, "User name"))).toBe("Alice Smith");
    expect(app.value(field(EDIT, "Email address"))).toBe("alice@example.com");
    expect(app.value(field(EDIT, "Profile name"))).toBe("Work");
    await app.clear(field(EDIT, "User name"));
    await app.type(field(EDIT, "User name"), "Alice Jones");
    await app.press(`id:${EDIT}-save`);
    await app.waitUntil(() => probeCount(app, `${EDIT}:open:false`) === 1);
    expect(probeCount(app, `${EDIT}:update:work:Alice Jones:alice`)).toBe(1);
    await openEditor(app, EDIT);
    expect(app.value(field(EDIT, "User name"))).toBe("Alice Jones");
    await app.press(`id:${EDIT}-save`);
    await app.waitUntil(() => probeCount(app, `${EDIT}:update:work:Alice Jones:alice`) === 2);
  });

  test("a store update while the editor is open does not replace the saved account reference", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, EDIT);
    expect(app.texts()).toContain("github.com");
    await app.keyboard.press("mod+shift+y");
    expect(probeCount(app, `${EDIT}:account-replaced`)).toBe(1);
    await app.press(`id:${EDIT}-save`);
    await app.waitUntil(() => probeCount(app, `${EDIT}:update:work:Alice Smith:alice`) === 1);
    expect(probeCount(app, `${EDIT}:update:work:Alice Smith:bob`)).toBe(0);
  });

  test("keyboard opens the first editor and Escape closes it without writing", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${EDIT}-dialog`);
    expect(app.accessibility(`id:${EDIT}-save`)).toMatchObject({ role: "button", name: "Save", disabled: false });
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(`id:${EDIT}-dialog`) === 0);
    expect(probeCount(app, `${EDIT}:open:false`)).toBe(1);
    expect(probeCount(app, `${EDIT}:update:work:Alice Smith:alice`)).toBe(0);
  });

  test("a new identity starts empty and needs a user name and email", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, NEW);
    expect(app.texts()).toContain("New identity");
    expect(app.value(field(NEW, "User name"))).toBe("");
    expect(app.count(`id:${NEW}-delete`)).toBe(0);
    await app.press(`id:${NEW}-save`);
    expect(app.texts()).toContain("User name and email are required");
    expect(probeCount(app, `${NEW}:open:false`)).toBe(0);
    await app.type(field(NEW, "User name"), "Bo");
    await app.type(field(NEW, "Email address"), "bo@example.com");
    await app.press(`id:${NEW}-save`);
    await app.waitUntil(() => probeCount(app, `${NEW}:create:Bo`) === 1);
  });

  test("the global identity is read-only and closes instead of saving", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, GLOBAL);
    expect(app.texts()).toContain("System-wide Git identity (read-only)");
    expect(app.enabled(field(GLOBAL, "User name"))).toBe(false);
    expect(app.count(`id:${GLOBAL}-save`)).toBe(0);
    expect(app.count(`id:${GLOBAL}-appearance`)).toBe(0);
    expect(probeCount(app, `${GLOBAL}:refresh`)).toBe(0);
    await app.press(`id:${GLOBAL}-cancel`);
    expect(probeCount(app, `${GLOBAL}:open:false`)).toBe(1);
  });

  test("signing needs a key, and the key field follows the checkbox", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, SIGNING);
    expect(app.enabled(field(SIGNING, "Signing key"))).toBe(true);
    await app.clear(field(SIGNING, "Signing key"));
    await app.press(`id:${SIGNING}-save`);
    expect(app.texts()).toContain("Signing key is required when commit signing is enabled");
    await app.press(`id:${SIGNING}-sign`);
    expect(app.enabled(field(SIGNING, "Signing key"))).toBe(false);
  });

  test("delete asks first, and only the confirmed delete removes the identity", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, EDIT);
    expect(probeCount(app, `${EDIT}:refresh`)).toBe(1);
    await app.press(`id:${EDIT}-delete`);
    await app.waitFor(`id:${EDIT}-delete-dialog`);
    await app.press(`id:${EDIT}-delete-cancel`);
    expect(probeCount(app, `${EDIT}:delete:work`)).toBe(0);
    await app.press(`id:${EDIT}-delete`);
    await app.waitFor(`id:${EDIT}-delete-dialog`);
    await app.press(`id:${EDIT}-delete-confirm`);
    await app.waitUntil(() => probeCount(app, `${EDIT}:delete:work`) === 1);
    await app.waitUntil(() => probeCount(app, `${EDIT}:open:false`) === 1);
  });

  test("the appearance menu picks a color and an icon", async () => {
    const app = await openUnit("git-identity-editor-dialog");
    await openEditor(app, NEW);
    expect(app.accessibility(`id:${NEW}-appearance`)?.label).toBe("Icon and color");
    await app.press(`id:${NEW}-appearance`);
    await app.waitFor(`id:${NEW}-color-type`);
    await app.press(`id:${NEW}-color-type`);
    expect(app.accessibility(`id:${NEW}-color-type`)?.pressed).toBe("true");
    await app.press(`id:${NEW}-icon-house`);
    expect(app.accessibility(`id:${NEW}-icon-house`)?.pressed).toBe("true");
  });
});

test("creating an identity reports a created one after another identity is opened meanwhile", async () => {
  const id = "git-identity-editor-dialog-new";
  const app = await openUnit("git-identity-editor-dialog", {}, { create: "held" });
  await app.press(`id:${id}-trigger`);
  await app.waitFor(`id:${id}-user-name`);
  await app.type(`id:${id}-dialog >> label:User name`, "Alice Jones");
  await app.type(`id:${id}-dialog >> label:Email address`, "alice@example.com");
  await app.press(`id:${id}-save`);
  await app.waitUntil(() => probeCount(app, `${id}:create:Alice Jones`) === 1);
  await app.keyboard.press("mod+shift+e");
  await app.waitUntil(() => app.shows("text:Profile created") || app.shows("text:Profile updated"));
  expect(app.shows("text:Profile created")).toBe(true);
});
