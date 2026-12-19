import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { headerPlaceMarkStates } from "../../src/ui/header-place-mark.states";
import interactions from "../../units/header-place-mark/interactions.json";
import reactDark from "../../units/header-place-mark/react.dark.layout.json";
import reactLight from "../../units/header-place-mark/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "header-place-mark";
const unnamed = "Машина без назви";
const gone = "Теки більше немає";
const space = "Робочий простір";
const machineHint = "Машина";
const spaceHint = "Ізольований простір";
const selector = (part: string) => `id:${unit}-${part}`;
const showsText = (app: App, part: string, text: string) => app.shows(`${selector(part)} >> text:${text}`);

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("HeaderPlaceMark", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's row, mark and icon heights and fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id } of headerPlaceMarkStates) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
      }
      expect(nodes.some((node) => node.testID === `${unit}-machine-branch-machine-icon`)).toBe(true);
      for (const node of nodes) {
        const target = `id:${node.testID}`;
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows the machine before the branch and keeps the machine without a branch", async () => {
    const app = await openUnit(unit);
    expect(showsText(app, "machine-branch-machine", "studio")).toBe(true);
    expect(showsText(app, "machine-branch-branch", "curious-engine")).toBe(true);
    expect(app.layout(selector("machine-branch-machine"))!.x).toBeLessThan(app.layout(selector("machine-branch-branch"))!.x);
    expect(showsText(app, "machine-only-machine", "studio")).toBe(true);
    expect(app.count(selector("machine-only-branch"))).toBe(0);
  });

  test("a local session shows only its branch, if there is one", async () => {
    const app = await openUnit(unit);
    expect(showsText(app, "local-branch-branch", "main")).toBe(true);
    expect(app.count(selector("local-branch-machine"))).toBe(0);
    expect(app.count(selector("local-branch-space"))).toBe(0);
    expect(app.count(selector("local-branch-gone"))).toBe(0);
    for (const part of ["machine", "space", "gone", "branch"]) {
      for (const row of ["empty", "empty-branch"]) expect(app.count(selector(`${row}-${part}`))).toBe(0);
    }
  });

  test("shows a space instead of the branch, or keeps the branch if the space has no name", async () => {
    const app = await openUnit(unit);
    expect(showsText(app, "space-space", space)).toBe(true);
    expect(showsText(app, "space-draft-space", space)).toBe(true);
    expect(app.count(selector("space-branch"))).toBe(0);
    expect(showsText(app, "space-unnamed-branch", "unnamed-space-branch")).toBe(true);
    expect(showsText(app, "space-unknown-branch", "unknown-space-branch")).toBe(true);
    expect(showsText(app, "machine-unnamed-machine", unnamed)).toBe(true);
    expect(showsText(app, "machine-unknown-machine", unnamed)).toBe(true);
  });

  test("a missing folder replaces the branch in a session but leaves a draft alone", async () => {
    const app = await openUnit(unit);
    expect(showsText(app, "folder-gone-gone", gone)).toBe(true);
    expect(app.count(selector("folder-gone-branch"))).toBe(0);
    expect(showsText(app, "machine-folder-gone-machine", "studio")).toBe(true);
    expect(showsText(app, "machine-folder-gone-gone", gone)).toBe(true);
    expect(app.count(selector("machine-folder-gone-branch"))).toBe(0);
    expect(showsText(app, "draft-folder-gone-branch", "kept-in-draft")).toBe(true);
    expect(app.count(selector("draft-folder-gone-gone"))).toBe(0);
  });

  test("keeps the branch on one line when narrow and puts the first mark at the RTL start", async () => {
    const app = await openUnit(unit);
    const narrow = app.layout(selector("narrow"))!;
    const branch = app.layout(selector("narrow-branch"))!;
    expect(branch.width).toBeLessThanOrEqual(narrow.width);
    expect(branch.height).toBe(app.layout(selector("local-branch-branch"))?.height);
    expect(app.layout(selector("rtl-machine"))!.x).toBeGreaterThan(app.layout(selector("rtl-branch"))!.x);
    expect(showsText(app, "rtl-machine", "محطة العمل")).toBe(true);
    expect(showsText(app, "rtl-branch", "feature/rtl")).toBe(true);
  });

  test("shows the same texts as the React fixture, with decorative icons and no controls", async () => {
    const app = await openUnit(unit);
    const nodes: ReferenceNode[] = reactLight.nodes;
    const texts = nodes.flatMap((node) => node.text ? [node.text] : []).sort();
    expect(texts).toContain(gone);
    expect(app.texts().sort()).toEqual(texts);
    expect(app.accessibility(selector("machine-branch-machine-icon"))).toBeNull();
    expect(app.accessibility(selector("space-space-icon"))).toBeNull();
    expect(app.accessibility(selector("folder-gone-gone-icon"))).toBeNull();
    expect(app.accessibility(selector("local-branch-branch-icon"))).toBeNull();
    expect(app.count("role:button")).toBe(0);
    await app.keyboard.press("tab");
    expect(app.texts().sort()).toEqual(texts);
  });

  test("shows the two translated title hints on hover and dismisses the machine hint on leave", async () => {
    for (const entry of interactions) {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      expect(app.texts()).not.toContain(machineHint);
      expect(app.texts()).not.toContain(spaceHint);
      const expectedHint = entry.from === `${unit}-space` ? spaceHint : machineHint;
      const [first, leave] = entry.steps;
      await app.hover(`id:${first.hover}`);
      await app.waitUntil(() => app.texts().includes(expectedHint));
      if (leave) {
        await app.hover(`id:${leave.hover}`);
        await app.waitUntil(() => !app.texts().includes(machineHint));
      }
    }
  });
});
