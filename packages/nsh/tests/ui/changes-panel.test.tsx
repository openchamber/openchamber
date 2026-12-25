import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { changesPanelStates } from "../../src/ui/changes-panel.states";
import reactDark from "../../units/changes-panel/react.dark.layout.json";
import reactLight from "../../units/changes-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...changesPanelStates];
const ids = [
  ...states.map(({ id }) => id),
  ...states.flatMap(({ id }) => [...Array.from({ length: 8 }, (_, index) => `${id}-item-${index}`), `${id}-revert-all`]),
];

describe("ChangesPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("changes-panel", { colorScheme: scheme });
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
    const app = await openUnit("changes-panel");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a header per group, then its files, then Revert all", async () => {
    const app = await openUnit("changes-panel");
    expect(app.count("id:changes-panel-base-item-6")).toBe(1);
    expect(app.count("id:changes-panel-base-item-7")).toBe(0);
    expect(app.count("id:changes-panel-revert-in-revert-all")).toBe(1);
    expect(app.count("id:changes-panel-base-revert-all")).toBe(0);
    expect(app.count("id:changes-panel-working-only-revert-all")).toBe(0);
    expect(app.count("id:changes-panel-empty-item-0")).toBe(0);
  });

  test("reports the first visible file paths", async () => {
    const app = await openUnit("changes-panel");
    expect(probeCount(app, "changes-panel-base:visible:5")).toBeGreaterThanOrEqual(1);
    expect(probeCount(app, "changes-panel-working-only:visible:3")).toBeGreaterThanOrEqual(1);
  });

  test("Revert all asks first; cancelling reverts nothing, confirming reverts every change once", async () => {
    const app = await openUnit("changes-panel");
    await app.press("id:changes-panel-revert-in-revert-all");
    await app.waitFor("id:changes-panel-revert-in-revert-all-cancel");
    await app.press("id:changes-panel-revert-in-revert-all-cancel");
    expect(probeCount(app, "changes-panel-revert-in:revertAll:5")).toBe(0);
    await app.press("id:changes-panel-revert-in-revert-all");
    await app.press("id:changes-panel-revert-in-revert-all-confirm");
    await app.waitUntil(() => probeCount(app, "changes-panel-revert-in:revertAll:5") === 1);
  });

  test("the Tree view setting groups files by folder, and a folder keeps the keyboard focus as it folds and opens", async () => {
    const flat = await openUnit("changes-panel");
    expect(flat.count("label:Collapse directory packages/nsh/src/ui")).toBe(0);
    const app = await openUnit("changes-panel", {}, { view: "tree" });
    const base = "id:changes-panel-base";
    const names = ["packages/nsh/src/ui", "dialog", "dialog.tsx", "button.tsx", "packages/ui/src/components/views/git", "ChangesPanel.tsx", "README.md"];
    const shown = () => names.filter((name) => app.count(`${base} >> text:${name}`) > 0);
    expect(shown()).toEqual(names);
    for (let stop = 0; stop < 3; stop++) await app.keyboard.press("tab");
    for (const rest of [names.filter((name) => !["dialog", "dialog.tsx", "button.tsx"].includes(name)), names]) {
      await app.keyboard.press("enter");
      expect(shown()).toEqual(rest);
    }
  });

  test("a folder row on the phone has 36 pt buttons", async () => {
    const app = await openUnit("changes-panel", {}, { view: "tree", phone: "true" });
    const panel = "id:changes-panel-working-only";
    const stage = app.layout(`${panel} >> label:Stage all changes in packages/ui/src/components/views/git`);
    expect({ width: stage?.width, height: stage?.height }).toEqual({ width: 36, height: 36 });
    expect(app.layout(`${panel} >> label:Collapse directory packages/ui/src/components/views/git`)?.height).toBe(36);
  });

  test("the file list is a list named for screen readers", async () => {
    const app = await openUnit("changes-panel");
    expect(app.count("label:Changed files")).toBeGreaterThanOrEqual(1);
  });
});
