import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileTreeToolbarStates } from "../../src/ui/file-tree-toolbar.states";
import interactionCases from "../../units/file-tree-toolbar/interactions.json";
import reactDark from "../../units/file-tree-toolbar/react.dark.layout.json";
import reactLight from "../../units/file-tree-toolbar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const base = fileTreeToolbarStates[0];
const add = "Neue Datei, neuer Ordner oder Upload";
const more = "Weitere Aktionen";
const menuLabels = {
  "new-file": "Neue Datei",
  "new-folder": "Neuer Ordner",
  upload: "Dateien hochladen",
  gitignored: "Gitignorierte Dateien anzeigen",
  refresh: "Aktualisieren",
  "collapse-all": "Alle einklappen",
};

const keys = new Map([["Tab", "tab"], ["Enter", "enter"], ["ArrowDown", "down"], ["Escape", "escape"], ["Home", "home"]]);
const button = (id: string, part: string) => `id:${id}-${part}`;
const moreButton = (id: string) => `id:${id} >> id:toolbar-more`;
const menuItem = (part: keyof typeof menuLabels) => `role:menuitem[${menuLabels[part]}]`;

async function fixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("file-tree-toolbar", { colorScheme });
  await app.waitUntil(() => app.accessibility(button(base.id, "add"))?.name === add);
  return app;
}

async function play(app: App, id: string) {
  const interaction = interactionCases.find((entry) => entry.id === `file-tree-toolbar-${id}`);
  if (!interaction) throw new Error(`Missing toolbar interaction: ${id}`);
  for (const step of interaction.steps) {
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if (step.press) await app.press(`id:${step.press}`);
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if (step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
  }
}

describe("FileTreeToolbar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await fixture(scheme);
      for (const { id, props } of fileTreeToolbarStates) {
        const targets = [id, `${id}-frame`];
        if (props.canCreateFile || props.canCreateFolder || props.canUpload) targets.push(`${id}-add`);
        for (const target of targets) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          if (!expected) throw new Error(`Missing React layout node for ${target}`);
          expectReactBox({ id: target, height: app.layout(`id:${target}`)?.height, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
            id: target, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await fixture();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only offers supported actions, and every control has its translated accessible name", async () => {
    const app = await fixture();
    for (const { id, props } of fileTreeToolbarStates) {
      expect(app.accessibility(moreButton(id))).toMatchObject({ role: "button", name: more });
      if (props.canCreateFile || props.canCreateFolder || props.canUpload) {
        expect(app.accessibility(button(id, "add"))).toMatchObject({ role: "button", name: add });
        const scenario = id === base.id ? "add-open" : `${id.slice("file-tree-toolbar-".length)}-open`;
        if (interactionCases.some((entry) => entry.id === `file-tree-toolbar-${scenario}`)) await play(app, scenario);
        else await app.press(button(id, "add"));
        for (const [part, shown] of [["new-file", props.canCreateFile], ["new-folder", props.canCreateFolder], ["upload", props.canUpload]] as const) {
          const selector = button(id, part);
          if (shown) {
            await app.waitFor(selector);
            expect(app.accessibility(selector)).toMatchObject({ role: "menuitem", name: menuLabels[part] });
          } else {
            expect(app.count(selector)).toBe(0);
          }
        }
        await app.keyboard.press("escape");
        for (const part of ["new-file", "new-folder", "upload"]) await app.waitFor(button(id, part), { state: "gone" });
      } else {
        expect(app.count(button(id, "add"))).toBe(0);
      }
    }
    await app.press(moreButton(base.id));
    await app.waitFor(menuItem("gitignored"));
    for (const part of ["gitignored", "refresh", "collapse-all"] as const) {
      expect(app.accessibility(menuItem(part))).toMatchObject({ role: "menuitem", name: menuLabels[part] });
    }
  });

  test("delivers each Add command once and uses the selected directory for creation and the root for upload", async () => {
    const app = await fixture();
    const { id, props } = base;
    await play(app, "create-file");
    await app.waitFor(button(id, "new-file"), { state: "gone" });
    expect(probeCount(app, `${id}:createFile:directory:${props.currentDirectory}`)).toBe(1);
    for (const [part, call] of [["new-folder", `createFolder:directory:${props.currentDirectory}`], ["upload", `upload:${props.root}`]]) {
      await play(app, part === "new-folder" ? "create-folder" : "upload-file");
      await app.waitFor(button(id, part), { state: "gone" });
      expect(probeCount(app, `${id}:${call}`)).toBe(1);
    }
  });

  test("a missing root and an upload already in progress disable only Upload", async () => {
    const app = await fixture();
    for (const name of ["no-root", "uploading"]) {
      const id = `file-tree-toolbar-${name}`;
      const state = fileTreeToolbarStates.find((entry) => entry.id === id);
      await play(app, `${name}-open`);
      expect(app.accessibility(button(id, "upload"))?.disabled).toBe(true);
      await expect(app.press(button(id, "upload"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${id}:upload:${state?.props.root}`)).toBe(0);
      expect(app.enabled(button(id, "new-file"))).toBe(true);
      expect(app.enabled(button(id, "new-folder"))).toBe(true);
      await app.keyboard.press("escape");
      await app.waitFor(button(id, "upload"), { state: "gone" });
    }
  });

  test("opens on Enter, moves the highlight with ArrowDown, and restores focus on Escape", async () => {
    const app = await fixture();
    await play(app, "add-keyboard");
    expect(app.accessibility(button(base.id, "add"))?.expanded).toBe(true);
    const highlighted = () => ["new-file", "new-folder", "upload"].filter((part) =>
      app.viewStyle(button(base.id, part))?.backgroundColor);
    const before = highlighted();
    expect(before).toHaveLength(1);
    await app.keyboard.press("down");
    const after = highlighted();
    expect(after).toHaveLength(1);
    expect(after).not.toEqual(before);
    await app.keyboard.press("end");
    expect(highlighted()).toEqual(["upload"]);
    await app.keyboard.press("escape");
    await app.waitFor(button(base.id, "new-file"), { state: "gone" });
    await app.keyboard.press("enter");
    await app.waitFor(button(base.id, "new-file"));
    await app.press(button(base.id, "upload"));
    expect(probeCount(app, `${base.id}:upload:${base.props.root}`)).toBe(1);
  });

  test("Escape dismisses the pointer-opened Add menu without picking an item", async () => {
    const app = await fixture();
    await play(app, "add-dismissed");
    await app.waitFor(button(base.id, "new-file"), { state: "gone" });
    expect(probeCount(app, `${base.id}:createFile:directory:${base.props.currentDirectory}`)).toBe(0);
  });

  test("More opens from the keyboard and runs Refresh and Collapse once per press", async () => {
    const app = await fixture();
    await play(app, "more-open");
    await app.waitFor(menuItem("refresh"));
    expect(app.accessibility(moreButton(base.id))?.expanded).toBe(true);
    await app.press(menuItem("refresh"));
    await app.waitFor(menuItem("refresh"), { state: "gone" });
    expect(probeCount(app, `${base.id}:refresh`)).toBe(1);
    await app.press(moreButton(base.id));
    await app.waitFor(menuItem("collapse-all"));
    await app.press(menuItem("collapse-all"));
    await app.waitFor(menuItem("collapse-all"), { state: "gone" });
    expect(probeCount(app, `${base.id}:collapse-all`)).toBe(1);
  });

  test("More toggles the gitignored preference in both directions", async () => {
    const app = await fixture();
    await play(app, "more-selected");
    await app.waitFor(menuItem("gitignored"));
    expect(probeCount(app, `${base.id}:gitignored:true`)).toBe(1);
    await app.press(menuItem("gitignored"));
    await app.waitFor(menuItem("gitignored"), { state: "gone" });
    expect(probeCount(app, `${base.id}:gitignored:false`)).toBe(1);
  });

  test("starts from the supplied enabled gitignore preference", async () => {
    const app = await fixture();
    const id = "file-tree-toolbar-gitignored";
    await app.press(moreButton(id));
    await app.press(menuItem("gitignored"));
    expect(probeCount(app, `${id}:gitignored:false`)).toBe(1);
    expect(probeCount(app, `${id}:gitignored:true`)).toBe(0);
  });

  test("hover shows the Add tooltip before any menu opens", async () => {
    const app = await fixture();
    await play(app, "add-tooltip");
    await app.waitUntil(() => app.texts().includes(add));
    expect(app.count(button(base.id, "new-file"))).toBe(0);
  });
});
