import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { comparisonCommits, commitComparisonSelectorStates } from "../../src/ui/commit-comparison-selector.states";
import reactDark from "../../units/commit-comparison-selector/react.dark.layout.json";
import reactLight from "../../units/commit-comparison-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "commit-comparison-selector";
const states = commitComparisonSelectorStates;
const search = "label:Search commits... >> nth=0";
const [first, second] = comparisonCommits;
const trigger = (id: string) => `id:${id}`;
const row = (id: string, hash: string) => `id:${id}-commits-${hash}`;

describe("CommitComparisonSelector", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { testID, bounds, background } of react.nodes) {
        if (!testID) continue;
        const selector = `id:${testID}`;
        expectReactBox({ id: testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: testID, height: bounds.height, fill: background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts().join("").replace(/\s+/g, " ");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.replace(/\s+/g, " "));
  });

  for (const mode of ["desktop", "phone", "tablet"] as const) {
    test(`${mode} shows metadata, supports keyboard search and shares a selection between pickers`, async () => {
      const desktop = mode === "desktop";
      const picker = desktop ? states.closed.id : states[mode].id;
      const other = desktop ? states.selected.id : `${unit}-second`;
      const app = await openUnit(desktop ? unit : `${unit}-${mode}`, mode === "phone" ? { width: 390, height: 844 } : {}, { interactive: "true" });

      expect(app.accessibility(trigger(picker))).toMatchObject({ role: "button", name: "Select commit", expanded: false });
      await app.press(trigger(picker));
      expect(app.accessibility(trigger(picker))?.expanded).toBe(true);
      expect(app.count("role:dialog[Select commit]")).toBe(mode === "phone" ? 1 : 0);
      if (mode === "phone") {
        expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
        await app.type(search, "");
      }
      expect(app.accessibility(search)?.name).toBe("Search commits...");
      const options = JSON.stringify(app.accessibility(`id:${picker}-commits-root`));
      expect(options).toContain('"role":"listbox"');
      expect(options).toContain('"role":"option"');
      expect(options).toContain(first.message);
      expect(options).toContain("Test Author");
      expect(options).toContain("2026");
      expect(options).toContain("aaaaaaaa");
      const firstRow = row(picker, first.hash);
      const secondRow = row(picker, second.hash);
      const highlight = reactLight.nodes.find((node) => node.testID === `${unit}-results-commits-${first.hash}`)?.background;
      expect(highlight).toBeTruthy();
      const expectHighlight = (id: string) =>
        expectReactBox({ id, fill: app.viewStyle(id)?.backgroundColor ?? null }, { id, fill: highlight });
      expectHighlight(firstRow);
      await app.keyboard.press("down");
      expectHighlight(secondRow);
      await app.keyboard.press("ctrl+p");
      expectHighlight(firstRow);
      await app.keyboard.press("ctrl+n");
      expectHighlight(secondRow);
      await app.keyboard.press("ctrl+k");
      expectHighlight(firstRow);
      await app.keyboard.press("ctrl+j");
      expectHighlight(secondRow);
      await app.keyboard.press("return");
      await app.waitFor(search, { state: "gone" });
      expect(app.accessibility(trigger(other))?.expanded).toBe(false);
      expect(app.shows(`${trigger(other)} >> text:bbbbbbbb`)).toBe(true);
      expect(probeCount(app, `${picker}:onRefresh`)).toBe(1);
      expect(probeCount(app, `${picker}:onSelect`)).toBe(1);
      expect(probeCount(app, `${picker}:selected:${second.hash}`)).toBe(1);

      await app.press(trigger(other));
      await app.type(search, "first");
      expect(app.shows(row(other, first.hash))).toBe(true);
      expect(app.shows(row(other, second.hash))).toBe(false);
      await app.keyboard.press("return");
      expect(app.shows(`${trigger(picker)} >> text:aaaaaaaa`)).toBe(true);
      expect(probeCount(app, `${other}:onRefresh`)).toBe(1);
      expect(probeCount(app, `${other}:onSelect`)).toBe(1);
      expect(probeCount(app, `${other}:selected:${first.hash}`)).toBe(1);
    });
  }

  test("opens by keyboard, clears a query on Escape, and calls selection once for a pointer press", async () => {
    const id = states.closed.id;
    const app = await openUnit(unit, {}, { interactive: "true" });
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.type(search, "no such commit");
    expect(app.shows(`id:${id}-commits-empty`)).toBe(true);
    await app.keyboard.press("escape");
    await app.waitFor(search, { state: "gone" });
    await app.press(trigger(id));
    expect(app.value(search)).toBe("");
    await app.press(row(id, second.hash));
    expect(probeCount(app, `${id}:onRefresh`)).toBe(2);
    expect(probeCount(app, `${id}:onSelect`)).toBe(1);
    expect(probeCount(app, `${id}:selected:${second.hash}`)).toBe(1);
  });

  test("opening while loading does not refresh or allow a stale selection", async () => {
    const id = states.loading.id;
    const app = await openUnit(`${unit}-loading`, {}, { interactive: "true" });
    await app.press(trigger(id));
    expect(app.shows(`id:${id}-loading`)).toBe(true);
    expect(app.shows(`id:${id}-error`)).toBe(false);
    expect(app.count(row(id, first.hash))).toBe(0);
    await app.type(search, "first");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id}:onRefresh`)).toBe(0);
    expect(probeCount(app, `${id}:onSelect`)).toBe(0);
  });

  test("Retry is named and calls refresh once without choosing a commit", async () => {
    const id = states.error.id;
    const app = await openUnit(`${unit}-error`);
    const retry = `id:${id}-retry`;
    expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Retry" });
    expect(app.texts()).toContain(states.error.props.error);
    await app.press(retry);
    expect(probeCount(app, `${id}:onRefresh`)).toBe(1);
    expect(probeCount(app, `${id}:onSelect`)).toBe(0);
    expect(app.shows(retry)).toBe(true);
  });

  test("opens an empty history with a search field and the empty message", async () => {
    const app = await openUnit(`${unit}-empty`);
    expect(app.shows(search)).toBe(true);
    expect(app.shows(`id:${states.empty.id}-commits-empty`)).toBe(true);
    expect(app.texts()).toContain("No commits found");
  });

  test("a phone sheet shows the last commit whole", async () => {
    const id = states.phone.id;
    const app = await openUnit(`${unit}-phone`, { width: 390, height: 844 }, { interactive: "true" });
    await app.press(trigger(id));
    const list = app.layout(`id:${id}-commits-root`);
    const last = app.layout(row(id, second.hash));
    if (!list || !last) throw new Error("the commit list is not drawn");
    expect(last.y + last.height).toBeLessThanOrEqual(list.y + list.height);
  });

  test("a phone sheet closes without choosing when its close button is pressed", async () => {
    const id = states.phone.id;
    const app = await openUnit(`${unit}-phone`, { width: 390, height: 844 }, { interactive: "true" });
    await app.press(trigger(id));
    await app.press("label:Close");
    expect(app.count("role:dialog[Select commit]")).toBe(0);
    expect(probeCount(app, `${id}:onRefresh`)).toBe(1);
    expect(probeCount(app, `${id}:onSelect`)).toBe(0);
  });
});
