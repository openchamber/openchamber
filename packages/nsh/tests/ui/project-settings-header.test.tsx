import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { FIXTURE_PROJECT_ICONS, projectSettingsHeaderStates } from "../../src/ui/project-settings-header.states";
import reactDark from "../../units/project-settings-header/react.dark.layout.json";
import reactLight from "../../units/project-settings-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const parts = ["appearance", "name", "path"];
const ids = projectSettingsHeaderStates.flatMap(({ id }) => [id, ...parts.map((part) => `${id}-${part}`)]);
const SYMBOL = "project-settings-header-symbol";

describe("ProjectSettingsHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-settings-header", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("project-settings-header");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the name field edits the project's name and the path shows under it", async () => {
    const app = await openUnit("project-settings-header");
    const field = `id:${SYMBOL}-name >> label:Project name`;
    expect(app.value(field)).toBe("openchamber");
    await app.type(field, "-app");
    expect(app.value(field)).toBe("openchamber-app");
    expect(app.texts()).toContain("/Users/me/projects/openchamber");
  });

  test("the appearance button opens the picker, and a symbol press sets the icon once", async () => {
    const app = await openUnit("project-settings-header");
    expect(app.accessibility(`id:${SYMBOL}-appearance`)?.role).toBe("button");
    expect(app.accessibility(`id:${SYMBOL}-appearance`)?.label).toBe("Change icon and color");
    await app.press(`id:${SYMBOL}-appearance`);
    await app.waitFor(`id:${SYMBOL}-symbol-rocket`);
    expect(app.accessibility(`id:${SYMBOL}-symbol-rocket`)?.pressed).toBe("true");
    expect(app.accessibility(`id:${SYMBOL}-symbol-none`)?.label).toBe("Folder");
    await app.press(`id:${SYMBOL}-symbol-code`);
    expect(probeCount(app, `${SYMBOL}:icon:code`)).toBe(1);
    expect(app.accessibility(`id:${SYMBOL}-symbol-code`)?.pressed).toBe("true");
  });

  test("the picker lists the folder and every project symbol, each named, and picking the folder clears the icon", async () => {
    const app = await openUnit("project-settings-header");
    await app.press(`id:${SYMBOL}-appearance`);
    await app.waitFor(`id:${SYMBOL}-symbol-rocket`);
    for (const entry of FIXTURE_PROJECT_ICONS) {
      const node = app.accessibility(`id:${SYMBOL}-symbol-${entry.key}`);
      expect({ key: entry.key, role: node?.role, label: node?.label }).toEqual({ key: entry.key, role: "button", label: entry.label });
    }
    await app.press(`id:${SYMBOL}-symbol-none`);
    expect(probeCount(app, `${SYMBOL}:icon:none`)).toBe(1);
    expect(app.accessibility(`id:${SYMBOL}-symbol-none`)?.pressed).toBe("true");
    expect(app.accessibility(`id:${SYMBOL}-symbol-rocket`)?.pressed).toBe("false");
  });

  test("the path is the project's path, also in a narrow header", async () => {
    const app = await openUnit("project-settings-header");
    expect(app.accessibility("id:project-settings-header-long-path")?.name).toBe("/Users/me/projects/clients/acme/a-project-with-a-very-long-name-for-the-settings-header/packages/web");
    expect(app.value("id:project-settings-header-plain-name >> label:Project name")).toBe("notes");
  });

  test("the color picker stays open while colors are picked in it", async () => {
    const app = await openUnit("project-settings-header");
    await app.press(`id:${SYMBOL}-appearance`);
    await app.waitFor(`id:${SYMBOL}-symbol-rocket`);
    await app.press("label:Custom color");
    await app.waitFor("label:Color hex code");
    await app.clear("label:Color hex code");
    await app.type("label:Color hex code", "#3366cc");
    await app.submit("label:Color hex code");
    expect(app.count("label:Color hex code")).toBe(2);
  });

  test("Escape closes the picker", async () => {
    const app = await openUnit("project-settings-header");
    await app.press(`id:${SYMBOL}-appearance`);
    await app.waitFor(`id:${SYMBOL}-symbol-rocket`);
    await app.keyboard.press("Escape");
    await app.waitFor(`id:${SYMBOL}-symbol-rocket`, { state: "gone" });
  });
});
