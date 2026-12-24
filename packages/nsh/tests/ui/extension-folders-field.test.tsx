import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { extensionFoldersFieldStates } from "../../src/ui/extension-folders-field.states";
import reactDark from "../../units/extension-folders-field/react.dark.layout.json";
import reactLight from "../../units/extension-folders-field/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...extensionFoldersFieldStates];

describe("ExtensionFoldersField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("extension-folders-field", { colorScheme: scheme });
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
    const app = await openUnit("extension-folders-field");
    expectReactTexts(app, reactLight.nodes);
  });

  test("with no folders it says the extension shows in every project", async () => {
    const app = await openUnit("extension-folders-field");
    expect(app.shows("id:extension-folders-field-empty-field-everywhere")).toBe(true);
    expect(app.count("id:extension-folders-field-folders-field-everywhere")).toBe(0);
  });

  test("folders under home are shown from ~ and their remove button is named after them", async () => {
    const app = await openUnit("extension-folders-field");
    expect(app.accessibility("id:extension-folders-field-folders-field-folder-0-path")?.name).toBe("~/projects/work");
    const remove = app.accessibility("id:extension-folders-field-folders-field-folder-0-remove");
    expect({ role: remove?.role, name: remove?.name }).toEqual({ role: "button", name: "Remove ~/projects/work" });
    expect(app.accessibility("id:extension-folders-field-folders-field-input >> label:Folder to limit the extension to")?.name).toBe("Folder to limit the extension to");
  });

  test("a long folder is cut short so its remove button stays inside the column", async () => {
    const app = await openUnit("extension-folders-field");
    for (const [id, index] of [["extension-folders-field-long", 0], ["extension-folders-field-narrow", 1], ["extension-folders-field-install-long", 0]] as const) {
      const frame = app.layout(`id:${id}-frame`);
      const remove = app.layout(`id:${id}-field-folder-${index}-remove`);
      if (!frame || !remove) throw new Error(`${id} is not drawn`);
      expect(remove.x + remove.width).toBeLessThanOrEqual(frame.x + frame.width);
    }
  });

  test("removing a folder saves the rest once", async () => {
    const app = await openUnit("extension-folders-field");
    await app.press("id:extension-folders-field-folders-field-folder-0-remove");
    await app.waitUntil(() => probeCount(app, "save:extension-folders-field-folders:/opt/shared/repos") === 1);
  });

  test("a busy section disables removing, typing and adding", async () => {
    const app = await openUnit("extension-folders-field");
    expect(app.accessibility("id:extension-folders-field-busy-field-folder-0-remove")?.disabled).toBe(true);
    expect(app.accessibility("id:extension-folders-field-busy-field-add")?.disabled).toBe(true);
    await pressDisabled(app, "id:extension-folders-field-busy-field-folder-0-remove");
    expect((app.storage()["__probe__"] ?? "")).not.toContain("save:extension-folders-field-busy");
  });

  test("Add folder is enabled only for a full path, and adds the draft and clears it", async () => {
    const app = await openUnit("extension-folders-field");
    expect(app.accessibility("id:extension-folders-field-install-invalid-field-add")?.disabled).toBe(true);
    expect(app.accessibility("id:extension-folders-field-install-field-add")?.disabled).toBe(true);
    expect(app.accessibility("id:extension-folders-field-install-draft-field-add")?.disabled).toBe(false);
    await app.press("id:extension-folders-field-install-draft-field-add");
    expect(probeCount(app, "change:extension-folders-field-install-draft:/Users/dev/notes|~/projects/work")).toBe(1);
    expect(probeCount(app, "draft:extension-folders-field-install-draft:")).toBe(1);
  });

  test("Return in the field adds the draft", async () => {
    const app = await openUnit("extension-folders-field");
    await app.submit("id:extension-folders-field-rtl-field-input");
    expect(probeCount(app, "change:extension-folders-field-rtl:/Users/dev/projects/work|~/projects/work")).toBe(1);
  });

  test("an invalid draft is not added", async () => {
    const app = await openUnit("extension-folders-field");
    await pressDisabled(app, "id:extension-folders-field-install-invalid-field-add");
    await app.submit("id:extension-folders-field-install-invalid-field-input");
    expect((app.storage()["__probe__"] ?? "")).not.toContain("change:extension-folders-field-install-invalid");
  });

  test("typing changes the held draft", async () => {
    const app = await openUnit("extension-folders-field");
    await app.type("id:extension-folders-field-install-field-input", "~");
    await app.waitUntil(() => (app.storage()["__probe__"] ?? "").includes("draft:extension-folders-field-install:~"));
  });
});
