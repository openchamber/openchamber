import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { branchComparisonSelectorStates } from "../../src/ui/branch-comparison-selector.states";
import reactDark from "../../units/branch-comparison-selector/react.dark.layout.json";
import reactLight from "../../units/branch-comparison-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = branchComparisonSelectorStates.flat();
const UNIT = "branch-comparison-selector";
const TRIGGER = `id:${UNIT}-interactive`;
const PICKER = `${TRIGGER}-picker-root`;
const SEARCH = `${PICKER} >> label:Search branches...`;
const row = (ref: string) => `${TRIGGER}-picker-${ref}`;
const close = (app: App) => app.waitUntil(() => !app.shows(PICKER));
const placements = [
  { name: "desktop", mobile: "false", tablet: "false" },
  { name: "phone", mobile: "true", tablet: "false" },
  { name: "tablet", mobile: "true", tablet: "true" },
];

describe("BranchComparisonSelector", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
    const app = await openUnit(UNIT);
    await app.waitFor("text:الفرع الأساسي");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const { name, mobile, tablet } of placements) {
    test(`selects repeated comparisons by keyboard, search and press on ${name}`, async () => {
      const app = await openUnit(UNIT, {}, { scenario: "selection", mobile, tablet });
      expect(app.accessibility(TRIGGER)).toMatchObject({ role: "button", name: "Base branch", expanded: false });
      await app.press(TRIGGER);
      await app.waitFor(PICKER);
      const phone = name === "phone";
      expect(app.accessibility(TRIGGER)?.expanded).toBe(true);
      expect(app.shows("id:panel-close")).toBe(phone);
      if (phone) {
        expect(app.accessibility("role:dialog[Base branch]")?.name).toBe("Base branch");
        expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close" });
        await app.type(SEARCH, "");
      }
      const picker = JSON.stringify(app.accessibility(PICKER));
      expect(picker).toContain('"role":"listbox"');
      expect(picker).toContain('"role":"option"');
      expect(picker).toContain('"name":"Search branches..."');
      for (const name of ["main", "parent", "origin/main"]) expect(picker).toContain(`"name":"${name}"`);
      expect(app.count(row("refs/heads/feature"))).toBe(0);
      expect(app.count(row("refs/heads/main"))).toBe(1);

      const refs = ["refs/heads/main", "refs/heads/parent", "refs/remotes/origin/main"];
      const fill = (ref: string) => app.viewStyle(row(ref))?.backgroundColor ?? null;
      const highlight = fill("refs/heads/main");
      expect(highlight).not.toBeNull();
      for (const [key, ref] of [
        ["down", "refs/heads/parent"], ["up", "refs/heads/main"],
        ["ctrl+n", "refs/heads/parent"], ["ctrl+p", "refs/heads/main"],
        ["ctrl+j", "refs/heads/parent"], ["ctrl+k", "refs/heads/main"],
      ]) {
        await app.keyboard.press(key);
        expect({ key, highlighted: refs.filter((candidate) => fill(candidate) === highlight) }).toEqual({ key, highlighted: [ref] });
      }
      await app.keyboard.press("return");
      await close(app);
      expect(probeCount(app, "onSelect:refs/heads/main")).toBe(1);
      expect(app.shows(`${TRIGGER} >> text:main`)).toBe(true);

      await app.press(TRIGGER);
      await app.type(SEARCH, "parent");
      expect(app.count(row("refs/heads/main"))).toBe(0);
      expect(app.count(row("refs/remotes/origin/main"))).toBe(0);
      expect(app.count(row("refs/heads/parent"))).toBe(1);
      await app.keyboard.press("return");
      await close(app);
      expect(probeCount(app, "onSelect:refs/heads/parent")).toBe(1);
      expect(app.shows(`${TRIGGER} >> text:parent`)).toBe(true);

      await app.press(TRIGGER);
      expect(app.value(SEARCH)).toBe("");
      await app.press(row("refs/remotes/origin/main"));
      await close(app);
      expect(probeCount(app, "onSelect:refs/remotes/origin/main")).toBe(1);
      expect(app.shows(`${TRIGGER} >> text:origin/main`)).toBe(true);

      await app.keyboard.press("ctrl+n");
      expect(app.shows(PICKER)).toBe(false);
      await app.press(TRIGGER);
      await app.type(SEARCH, "no-such-branch");
      expect(app.shows("text:No branches found.")).toBe(true);
      await app.keyboard.press("escape");
      await close(app);
      expect(probeCount(app, "onSelect")).toBe(3);
    });
  }

  for (const mobile of ["false", "true"]) {
    test(`a disabled trigger cannot open or report a press (mobile=${mobile})`, async () => {
      const app = await openUnit(UNIT, {}, { scenario: "disabled", mobile });
      expect(app.accessibility(TRIGGER)).toMatchObject({ role: "button", name: "Base branch", disabled: true });
      await expect(app.press(TRIGGER)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.shows(PICKER)).toBe(false);
      expect(probeCount(app, "onSelect")).toBe(0);
    });

    for (const [primaryRemote, expected] of [
      ["origin", ["refs/remotes/origin/main", "refs/heads/alpha", "refs/remotes/upstream/main"]],
      ["upstream", ["refs/remotes/upstream/main", "refs/heads/alpha", "refs/remotes/origin/main"]],
      ["", ["refs/heads/alpha", "refs/remotes/origin/main", "refs/remotes/upstream/main"]],
    ] as const) {
      test(`only the bound remote default goes first (mobile=${mobile}, binding=${primaryRemote})`, async () => {
        const app = await openUnit(UNIT, {}, { scenario: "ordering", mobile, primaryRemote });
        await app.press(TRIGGER);
        const positions = expected.map((ref) => app.layout(row(ref))?.y ?? Number.NaN);
        expect(positions[0]).toBeLessThan(positions[1]);
        expect(positions[1]).toBeLessThan(positions[2]);
        await app.press(row(expected[0]));
        await close(app);
        expect(probeCount(app, `onSelect:${expected[0]}`)).toBe(1);
        expect(probeCount(app, "onSelect")).toBe(1);
      });
    }
  }

  test("insets the rows and separates Automatic from the branches as React does", async () => {
    const app = await openUnit(UNIT, {}, { scenario: "automatic" });
    await app.press(TRIGGER);
    await app.waitFor(PICKER);
    const box = (selector: string) => {
      const layout = app.layout(selector);
      if (!layout) throw new Error(`${selector} is not drawn`);
      return layout;
    };
    const picker = box(PICKER);
    const [automatic, main, parent] = ["automatic", "refs/heads/main", "refs/heads/parent"].map((ref) => box(row(ref)));
    expect(automatic.x - picker.x).toBe(4);
    expect(picker.x + picker.width - (automatic.x + automatic.width)).toBe(10);
    expect(main.y - (automatic.y + automatic.height)).toBe(8);
    expect(parent.y - (main.y + main.height)).toBe(0);
    await app.type(SEARCH, "zzzz");
    expect(box(`${TRIGGER}-picker-empty`).y - picker.y).toBe(32);
  });

  test("switches from a detected base to a manual base and back to Automatic", async () => {
    const app = await openUnit(UNIT, {}, { scenario: "automatic" });
    expect(app.shows(`${TRIGGER} >> text:origin/main`)).toBe(true);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.shows(`${row("automatic")}-check`)).toBe(true);
    expect(app.shows(`${row("refs/remotes/origin/main")}-check`)).toBe(false);
    const fill = (ref: string) => app.viewStyle(row(ref))?.backgroundColor ?? null;
    const highlight = fill("automatic");
    expect(highlight).not.toBeNull();
    const expectHighlighted = (ref: string) => {
      const refs = ["automatic", "refs/heads/main", "refs/remotes/origin/main"];
      expect(refs.filter((candidate) => fill(candidate) === highlight)).toEqual([ref]);
    };
    await app.keyboard.press("cmd+down");
    expectHighlighted("refs/remotes/origin/main");
    await app.keyboard.press("alt+up");
    expectHighlighted("automatic");
    await app.keyboard.press("alt+down");
    expectHighlighted("refs/heads/main");
    await app.keyboard.press("cmd+up");
    expectHighlighted("automatic");
    await app.type(SEARCH, "main");
    expect(app.shows(row("automatic"))).toBe(false);
    await app.press(row("refs/heads/main"));
    await close(app);
    expect(probeCount(app, "onSelect:refs/heads/main")).toBe(1);
    expect(app.shows(`${TRIGGER} >> text:main`)).toBe(true);

    await app.press(TRIGGER);
    expect(app.shows(`${row("automatic")}-check`)).toBe(false);
    expect(app.shows(`${row("refs/heads/main")}-check`)).toBe(true);
    await app.press(row("automatic"));
    await close(app);
    expect(probeCount(app, "onSelectAutomatic")).toBe(1);
    expect(probeCount(app, "onSelect")).toBe(1);
    expect(app.shows(`${TRIGGER} >> text:origin/main`)).toBe(true);
  });

  test("the phone close button and backdrop dismiss without selecting", async () => {
    const app = await openUnit(UNIT, {}, { scenario: "selection", mobile: "true" });
    await app.press(TRIGGER);
    await app.press("id:panel-close");
    await close(app);
    await app.press(TRIGGER);
    await app.press("id:panel-overlay", { position: { x: 20, y: 120 } });
    await close(app);
    expect(probeCount(app, "onSelect")).toBe(0);
  });

  test("the desktop tooltip follows the selected base", async () => {
    const app = await openUnit(UNIT, {}, { scenario: "selection" });
    await app.hover(TRIGGER);
    await app.waitFor("text:Choose a branch to compare with");
    await app.press(TRIGGER);
    // The pointer goes to the row, so it comes back to the button as a person's does.
    await app.hover(row("refs/remotes/origin/main"));
    await app.press(row("refs/remotes/origin/main"));
    await close(app);
    await app.hover(TRIGGER);
    await app.waitFor("text:Comparing with origin/main");
    expect(probeCount(app, "onSelect:refs/remotes/origin/main")).toBe(1);
  });
});
