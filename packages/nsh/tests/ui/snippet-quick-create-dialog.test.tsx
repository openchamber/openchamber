import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/snippet-quick-create-dialog/react.dark.layout.json";
import reactLight from "../../units/snippet-quick-create-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = "snippet-quick-create-dialog";
const PARTS = ["popup", "header", "title", "description", "form", "name-field", "name", "scope", "status", "content-group", "content", "footer", "cancel", "save"].map((part) => `${ID}-${part}`);

describe("SnippetQuickCreateDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`the dialog's parts are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      for (const id of PARTS) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    expectReactTexts(app, reactLight.nodes);
  });

  test("text from the chat is offered under a name suggested from its first words, saved globally by default", async () => {
    const app = await openUnit(ID);
    const texts = app.texts();
    expect(texts).toContain("Save as snippet");
    expect(texts).toContain("Type #explain-what-this in a prompt to insert this text.");
    expect(texts).toContain("Saved as explain-what-this");
    expect(texts).toContain("Global");
    expect(probeCount(app, `${ID}:loadSnippets`)).toBe(1);
  });

  test("a suggested name that is taken gets a number", async () => {
    const app = await openUnit(`${ID}-suggested-taken`);
    expect(app.texts()).toContain("Saved as summarize-the-diff-2");
  });

  test("with no text the title says new snippet and Save is disabled", async () => {
    const app = await openUnit(`${ID}-new`);
    expect(app.texts()).toContain("New snippet");
    expect(app.accessibility(`id:${ID}-new-save`)?.disabled).toBe(true);
    await expect(app.press(`id:${ID}-new-save`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("a name another snippet uses, as its name or an alias, is refused in the status line", async () => {
    const app = await openUnit(`${ID}-taken`);
    expect(app.texts()).toContain("#rv is already used by another snippet");
    expect(app.accessibility(`id:${ID}-taken-save`)?.disabled).toBe(true);
  });

  test("an invalid name explains the rule", async () => {
    const app = await openUnit(`${ID}-invalid`);
    expect(app.texts().some((text) => text.startsWith("A name starts with a letter or number"))).toBe(true);
    expect(app.accessibility(`id:${ID}-invalid-save`)?.disabled).toBe(true);
  });

  test("typing turns spaces into dashes and drops other characters", async () => {
    const app = await openUnit(`${ID}-named`);
    await app.type("label:Name", " two words!");
    expect(app.texts()).toContain("Saved as explain-empty-two-words");
  });

  test("Save creates the snippet once with its scope, reports the name and closes", async () => {
    const app = await openUnit(`${ID}-named`);
    await app.press(`id:${ID}-named-save`);
    await app.waitUntil(() => probeCount(app, `${ID}-named:closeQuickCreate`) === 1);
    expect(probeCount(app, `${ID}-named:createSnippet:explain-empty:global:58`)).toBe(1);
    expect(probeCount(app, `${ID}-named:onSaved:explain-empty`)).toBe(1);
  });

  test("the scope select is named and saves the project scope once chosen", async () => {
    const app = await openUnit(`${ID}-named`);
    const scope = app.accessibility(`id:${ID}-named-scope`);
    expect(scope?.role).toBe("combobox");
    expect(scope?.name).toBe("Snippet scope");
    await app.press(`id:${ID}-named-scope`);
    await app.press("text:Project");
    await app.press(`id:${ID}-named-save`);
    await app.waitUntil(() => probeCount(app, `${ID}-named:closeQuickCreate`) === 1);
    expect(probeCount(app, `${ID}-named:createSnippet:explain-empty:project:58`)).toBe(1);
  });

  test("Return in the name field saves", async () => {
    const app = await openUnit(`${ID}-named`);
    await app.type("label:Name", "");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `${ID}-named:onSaved:explain-empty`) === 1);
  });

  test("a refused save keeps the dialog open and reports nothing as saved", async () => {
    const app = await openUnit(`${ID}-failed`);
    await app.press(`id:${ID}-failed-save`);
    await app.waitUntil(() => probeCount(app, `${ID}-failed:createSnippet:will-fail:global:24`) === 1);
    expect(probeCount(app, `${ID}-failed:onSaved:will-fail`)).toBe(0);
    expect(probeCount(app, `${ID}-failed:closeQuickCreate`)).toBe(0);
    expect(app.accessibility(`id:${ID}-failed-save`)?.disabled ?? false).toBe(false);
  });

  test("while saving the button says so and cannot be pressed again", async () => {
    const app = await openUnit(`${ID}-pending`);
    await app.press(`id:${ID}-pending-save`);
    expect(app.texts()).toContain("Saving...");
    expect(app.accessibility(`id:${ID}-pending-save`)?.disabled).toBe(true);
    expect(probeCount(app, `${ID}-pending:createSnippet:slow-save:global:35`)).toBe(1);
  });

  test("Cancel, the close button and Escape each close once", async () => {
    const app = await openUnit(ID);
    expect(app.accessibility(`id:${ID}-cancel`)?.role).toBe("button");
    expect(app.accessibility(`id:${ID}-cancel`)?.name).toBe("Cancel");
    await app.press(`id:${ID}-cancel`);
    expect(probeCount(app, `${ID}:closeQuickCreate`)).toBe(1);
    await app.press("label:Close");
    expect(probeCount(app, `${ID}:closeQuickCreate`)).toBe(2);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${ID}:closeQuickCreate`)).toBe(3);
  });

  test("the fields are named for assistive technology", async () => {
    const app = await openUnit(ID);
    expect(app.count("label:Name")).toBeGreaterThan(0);
    expect(app.count("label:Content")).toBeGreaterThan(0);
  });
});
