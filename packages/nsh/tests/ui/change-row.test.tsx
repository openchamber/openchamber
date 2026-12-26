import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { changeRowStates } from "../../src/ui/change-row.states";
import reactDark from "../../units/change-row/react.dark.layout.json";
import reactLight from "../../units/change-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...changeRowStates];

describe("ChangeRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("change-row", { colorScheme: scheme });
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
    const app = await openUnit("change-row");
    // The long name leaves its folder no width, so neither app shows "notes".
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => ({ ...node, text: node.text?.replace(/^notes\//, "/") })));
  });

  test("a press on the row opens the diff once", async () => {
    const app = await openUnit("change-row");
    await app.press("id:change-row-modified-status");
    expect(probeCount(app, "change-row-modified:onViewDiff")).toBe(1);
    expect(probeCount(app, "change-row-modified:onAction")).toBe(0);
  });

  test("the action and revert buttons act once and do not open the diff", async () => {
    const app = await openUnit("change-row");
    await app.hover("id:change-row-modified");
    await app.press("id:change-row-modified-action");
    await app.press("id:change-row-modified-revert");
    expect(probeCount(app, "change-row-modified:onAction")).toBe(1);
    expect(probeCount(app, "change-row-modified:onRevert")).toBe(1);
    expect(probeCount(app, "change-row-modified:onViewDiff")).toBe(0);
  });

  test("a reverting row disables its revert button", async () => {
    const app = await openUnit("change-row");
    expect(app.enabled("id:change-row-reverting-revert")).toBe(false);
    await expect(app.press("id:change-row-reverting-revert")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "change-row-reverting:onRevert")).toBe(0);
  });

  test("without showRevert there is no revert button", async () => {
    const app = await openUnit("change-row");
    expect(app.count("id:change-row-no-revert-revert")).toBe(0);
  });

  test("the status letter is named by its change", async () => {
    const app = await openUnit("change-row");
    expect(app.accessibility("id:change-row-modified-status")?.label).toBe("Modified file");
    expect(app.texts()).toContain("!");
  });

  test("controls are buttons named for the file", async () => {
    const app = await openUnit("change-row");
    const action = app.accessibility("id:change-row-modified-action");
    expect({ role: action?.role, label: action?.label }).toEqual({ role: "button", label: "Stage packages/ui/src/components/views/git/ChangeRow.tsx" });
    const revert = app.accessibility("id:change-row-modified-revert");
    expect({ role: revert?.role, label: revert?.label }).toEqual({ role: "button", label: "Revert changes in packages/ui/src/components/views/git/ChangeRow.tsx" });
    expect(app.accessibility("id:change-row-added-staged-action")?.label).toBe("Unstage packages/nsh/src/ui/change-row.tsx");
  });

  test("a name-only row shows the file names with the rename arrow", async () => {
    const app = await openUnit("change-row");
    expect(app.texts().join("\n")).toContain("path-label.tsx → changed-path-label.tsx");
  });
});
