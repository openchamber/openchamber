import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { extensionsPageStates } from "../../src/ui/extensions-page.states";
import reactDark from "../../units/extensions-page/react.dark.layout.json";
import reactLight from "../../units/extensions-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...extensionsPageStates];
const ID = "extensions-page";

describe("ExtensionsPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("extensions-page", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("extensions-page");
    expectReactTexts(app, reactLight.nodes, ["Extensions"]);
  });

  test("opening the page reloads the catalog once and lists every extension with its status", async () => {
    const app = await openUnit("extensions-page");
    expect(probeCount(app, `${ID}:load`)).toBe(1);
    for (const guest of ["jira-bridge", "matrix-bridge", "slack-notify", "git-panel"]) expect(app.shows(`id:${ID}-card-${guest}`)).toBe(true);
    expect(app.shows(`id:${ID}-unreadable-0`)).toBe(true);
    const texts = app.texts();
    expect(texts).toContain("Enabled");
    expect(texts).toContain("Disabled");
    expect(texts).toContain("Needs approval");
    expect(texts).toContain("Update available · v1.3.0");
  });

  test("Browse opens the community extensions page", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-browse`);
    expect(probeCount(app, `${ID}:open:https://openchamber.dev/extensions/`)).toBe(1);
  });

  test("a card opens its detail, and Back returns to the grid", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-card-jira-bridge-card`);
    await app.waitFor(`id:${ID}-detail`);
    expect(app.shows(`id:${ID}-detail-update`)).toBe(true);
    expect(app.texts()).toContain("/home/dev/.openchamber/extensions/jira-bridge");
    await app.press(`id:${ID}-detail-update-action`);
    expect(probeCount(app, `${ID}:update:jira-bridge`)).toBe(1);
  });

  test("disabling from the detail asks the service once and closes the extension's tabs", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-card-jira-bridge-card`);
    await app.waitFor(`id:${ID}-detail-toggle`);
    expect(app.accessibility(`id:${ID}-detail-toggle`)?.name).toBe("Disable Jira Bridge");
    await app.press(`id:${ID}-detail-toggle`);
    await app.waitUntil(() => probeCount(app, `${ID}:enabled:jira-bridge:false`) === 1);
    await app.waitUntil(() => probeCount(app, `${ID}:close-tabs:jira-bridge`) === 1);
  });

  test("removing an unreadable extension uninstalls it once", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-unreadable-0-remove`);
    await app.waitUntil(() => probeCount(app, `${ID}:uninstall:broken-ext`) === 1);
  });

  test("the add dialog installs by path and offers to reinstall a taken one", async () => {
    const app = await openUnit("extensions-page");
    await app.press(`id:${ID}-add`);
    await app.waitFor(`id:${ID}-add-dialog`);
    await app.type(`id:${ID}-add-input >> label:Folder, ZIP, or URL`, "/home/dev/projects/jira-bridge");
    await app.press(`id:${ID}-add-submit`);
    await app.waitUntil(() => probeCount(app, `${ID}:install:/home/dev/projects/jira-bridge`) === 1);
    await app.waitFor(`id:${ID}-reinstall-dialog`);
  });
});
