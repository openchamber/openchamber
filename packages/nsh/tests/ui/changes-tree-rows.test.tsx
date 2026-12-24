import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { changesTreeRowsStates } from "../../src/ui/changes-tree-rows.states";
import reactDark from "../../units/changes-tree-rows/react.dark.layout.json";
import reactLight from "../../units/changes-tree-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ChangesTreeRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("changes-tree-rows", { colorScheme: scheme });
      const ids = changesTreeRowsStates.flatMap((state) => {
        const { id } = state;
        return [
          id, `${id}-row`, `${id}-lane`, `${id}-lane-stage`,
          ...(state.kind === "directory" || state.revert !== "none" ? [`${id}-lane-revert`] : []),
          ...(state.kind === "directory" && !state.expanded ? [`${id}-count`] : []),
        ];
      });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("changes-tree-rows");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a file row opens its diff once and names the change; the current one is highlighted", async () => {
    const app = await openUnit("changes-tree-rows");
    expect(app.accessibility("id:changes-tree-rows-modified-row")?.role).toBe("button");
    expect(app.accessibility("id:changes-tree-rows-modified-row")?.name).toBe("M model.ts");
    expect(app.viewStyle("id:changes-tree-rows-selected-row")?.backgroundColor).not.toBe(app.viewStyle("id:changes-tree-rows-modified-row")?.backgroundColor);
    await app.press("id:changes-tree-rows-modified-row");
    expect(probeCount(app, "view:changes-tree-rows-modified")).toBe(1);
  });

  for (const [key, action, other] of [["space", "stage", "view"], ["enter", "view", "stage"]]) {
    test(`Tab and ${key} fire only the file's ${action} action`, async () => {
      const app = await openUnit("changes-tree-rows");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, `${action}:changes-tree-rows-modified`)).toBe(1);
      expect(probeCount(app, `${other}:changes-tree-rows-modified`)).toBe(0);
    });
  }

  test("stage and revert each act once; a revert in flight is disabled", async () => {
    const app = await openUnit("changes-tree-rows");
    await app.press("id:changes-tree-rows-modified-lane-stage");
    expect(probeCount(app, "stage:changes-tree-rows-modified")).toBe(1);
    await app.press("id:changes-tree-rows-modified-lane-revert");
    expect(probeCount(app, "revert:changes-tree-rows-modified")).toBe(1);
    expect(app.accessibility("id:changes-tree-rows-reverting-lane-revert")?.disabled).toBe(true);
    await expect(app.press("id:changes-tree-rows-reverting-lane-revert")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "revert:changes-tree-rows-reverting")).toBe(0);
    expect(probeCount(app, "view:changes-tree-rows-modified")).toBe(0);
    expect(app.count("id:changes-tree-rows-untracked-lane-revert")).toBe(0);
    expect(app.accessibility("id:changes-tree-rows-staged-lane-stage")?.name).toBe("Unstage");
  });

  test("a directory row toggles, names its action, and shows its file count only while collapsed", async () => {
    const app = await openUnit("changes-tree-rows");
    expect(app.accessibility("id:changes-tree-rows-directory-row")?.name).toBe("Expand directory src/lib");
    expect(app.accessibility("id:changes-tree-rows-directory-row")?.expanded).toBe(false);
    expect(app.count("id:changes-tree-rows-directory-count")).toBe(1);
    expect(app.count("id:changes-tree-rows-directory-open-count")).toBe(0);
    await app.press("id:changes-tree-rows-directory-row");
    expect(probeCount(app, "toggle:changes-tree-rows-directory")).toBe(1);
    await app.waitUntil(() => app.accessibility("id:changes-tree-rows-directory-row")?.expanded === true, { timeout: 1000 });
  });

  test("in a scrolled tree the lane stays at the visible end and its fade reaches 32 pt before it", async () => {
    const app = await openUnit("changes-tree-rows");
    for (const id of ["changes-tree-rows-scrolled", "changes-tree-rows-scrolled-rtl"]) {
      const frame = app.layout(`id:${id}-frame`);
      const lane = app.layout(`id:${id}-lane`);
      const fade = app.layout(`id:${id}-lane-fade`);
      expect(frame && lane && fade).toBeTruthy();
      if (!frame || !lane || !fade) continue;
      const rtl = id.endsWith("-rtl");
      expect(Math.round(rtl ? lane.x - frame.x : frame.x + frame.width - (lane.x + lane.width))).toBe(0);
      expect(Math.round(fade.width - lane.width)).toBe(32);
    }
  });
});

