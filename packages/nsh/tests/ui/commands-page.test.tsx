import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { commandsPageStates } from "../../src/ui/commands-page.states";
import reactDark from "../../units/commands-page/react.dark.layout.json";
import reactLight from "../../units/commands-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...commandsPageStates];
const PARTS = ["description", "template", "subagent", "template-hint", "variant"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];
const TEMPLATE = "id:commands-page-base-template";
const DESCRIPTION = "id:commands-page-base-description";

describe("CommandsPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("commands-page", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const box = id.endsWith("-description") || id.endsWith("-template") ? `id:${id}-field` : `id:${id}`;
        expectReactBox({ id, height: app.layout(box)?.height, fill: app.viewStyle(box)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("commands-page");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("an existing command shows its name as the title and fills the form from it", async () => {
    const app = await openUnit("commands-page");
    expect(app.count("id:commands-page-base >> text:/review")).toBe(1);
    expect(app.value("id:commands-page-base-description")).toBe("Review the staged changes before a commit");
    expect(app.accessibility("id:commands-page-base-subagent")?.checked).toBe("true");
    expect(app.count("id:commands-page-base-create")).toBe(0);
  });

  test("toggling subagent saves the command once", async () => {
    const app = await openUnit("commands-page");
    await app.press("id:commands-page-base-subagent");
    await app.waitUntil(() => probeCount(app, "updateCommand:review") === 1);
    expect(app.accessibility("id:commands-page-base-subagent")?.checked).toBe("false");
    expect((app.storage().__probe__ ?? "").includes("write:review:false:Review the staged changes before a commit:")).toBe(true);
  });

  test("without a selected command the page says so", async () => {
    const app = await openUnit("commands-page");
    await app.press("id:commands-page-show-empty");
    expect(app.count("id:commands-page-base-description")).toBe(0);
    expect(app.count("id:commands-page-base >> text:Select a command from the sidebar")).toBe(1);
  });

  test("a new command is created only with a name and a template, then selected", async () => {
    const app = await openUnit("commands-page");
    await app.press("id:commands-page-show-new");
    await app.waitFor("id:commands-page-base-create");
    expect(app.value("id:commands-page-base-name")).toBe("deploy");
    expect(app.enabled("id:commands-page-base-create")).toBe(false);
    await app.type("id:commands-page-base-template", "Deploy $ARGUMENTS");
    await app.waitUntil(() => app.enabled("id:commands-page-base-create"));
    await app.press("id:commands-page-base-create");
    await app.waitUntil(() => probeCount(app, "createCommand:deploy") === 1);
    expect(probeCount(app, "create:deploy:user:Deploy $ARGUMENTS")).toBe(1);
    await app.waitUntil(() => app.count("id:commands-page-base-create") === 0);
    expect(app.count("id:commands-page-base >> text:/deploy")).toBe(1);
  });

  test("cancelling a new command leaves the empty page", async () => {
    const app = await openUnit("commands-page");
    await app.press("id:commands-page-show-new");
    await app.press("id:commands-page-base-cancel");
    expect(app.count("id:commands-page-base-create")).toBe(0);
    expect(app.count("id:commands-page-base-description")).toBe(0);
    expect(probeCount(app, "createCommand:deploy")).toBe(0);
  });

  test("a refreshed catalog cannot overwrite a newer edit queued behind a save", async () => {
    const app = await openUnit("commands-page", {}, { write: "slow" });
    const write = (template: string) => `write:review:true:Review the staged changes before a commit:${template}`;
    await app.clear(TEMPLATE);
    await app.type(TEMPLATE, " Older edit ");
    await app.press("id:commands-page-load");
    await app.waitUntil(() => probeCount(app, write("Older edit")) === 1);

    await app.clear(TEMPLATE);
    await app.type(TEMPLATE, "Newer edit");
    await app.press("id:commands-page-publish");
    expect(app.value(TEMPLATE)).toBe("Newer edit");
    expect(probeCount(app, "updateCommand:review")).toBe(1);
    await app.press("id:commands-page-finish");
    await app.waitUntil(() => probeCount(app, write("Newer edit")) === 1);
    await app.press("id:commands-page-fail");
    expect(app.value(TEMPLATE)).toBe("Newer edit");
    await app.type(TEMPLATE, "");
    await app.press("id:commands-page-load");
    await app.waitUntil(() => probeCount(app, write("Newer edit")) === 2);
    await app.press("id:commands-page-publish");
    await app.press("id:commands-page-finish");
  });

  test("loading the catalog while creating keeps the unsaved draft", async () => {
    const app = await openUnit("commands-page");
    await app.press("id:commands-page-show-new");
    await app.type(TEMPLATE, "Keep this draft");
    await app.press("id:commands-page-load");
    expect(app.value(TEMPLATE)).toBe("Keep this draft");
    expect(probeCount(app, "createCommand:deploy")).toBe(0);
  });

  test("a newly created command accepts edits before the catalog confirms it", async () => {
    const app = await openUnit("commands-page", {}, { create: "late" });
    await app.press("id:commands-page-show-new");
    await app.type(TEMPLATE, "Deploy $ARGUMENTS");
    await app.press("id:commands-page-base-create");
    await app.waitUntil(() => app.count("id:commands-page-base-create") === 0);
    await app.clear(DESCRIPTION);
    await app.type(DESCRIPTION, "Review staged changes");
    await app.press("id:commands-page-load");
    expect(app.value(DESCRIPTION)).toBe("Review staged changes");
    expect(probeCount(app, "write:deploy:false:Review staged changes:Deploy $ARGUMENTS")).toBe(1);
  });
});
