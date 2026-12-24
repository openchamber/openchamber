import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { LONG_BRANCH, multirunBranchSelectorStates } from "../../src/ui/multirun-branch-selector.states";
import reactDark from "../../units/multirun-branch-selector/react.dark.layout.json";
import reactLight from "../../units/multirun-branch-selector/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (suffix: string) => `multirun-branch-selector-${suffix}`;
const selector = (suffix: string) => `id:${id(suffix)}`;
const disabled = new Set(["loading", "loading-status", "not-git", "no-directory", "unknown", "disabled", "rtl"].map(id));
const prompt = "Select source branch...";

describe("BranchSelector (multirun)", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("multirun-branch-selector", { colorScheme: scheme });
      for (const { id: stateID } of multirunBranchSelectorStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) throw new Error(`React did not capture ${stateID}`);
        const trigger = `id:${stateID}`;
        expect(app.count(trigger)).toBe(1);
        const style = app.viewStyle(trigger);
        expectReactBox({ id: stateID, height: app.layout(trigger)?.height, fill: style?.backgroundColor ?? null, opacity: style?.effectiveOpacity }, {
          id: stateID, height: expected.bounds.height, fill: expected.background, opacity: expected.effectiveOpacity,
        });
        expect(expected.text).toBeTruthy();
        expect(app.spanStyle(`${trigger} >> text:${expected.text}`).color).toBe(expected.color);
      }
    });
  }

  test("each trigger exposes its displayed value or placeholder as its combobox name", async () => {
    const app = await openUnit("multirun-branch-selector");
    for (const { id: stateID, props } of multirunBranchSelectorStates) {
      const node = app.accessibility(`id:${stateID}`);
      expect(node).toMatchObject({
        role: "combobox",
        name: props.value || (stateID === id("loading") ? "Loading branches..." : prompt),
        disabled: disabled.has(stateID),
        expanded: false,
      });
    }
  });

  test("the trigger keeps the raw remote value, preserves loading values, and fits the narrow frame", async () => {
    const app = await openUnit("multirun-branch-selector");
    const texts = app.texts();
    expect(texts).toContain("remotes/origin/release/1.4");
    expect(texts).toContain(LONG_BRANCH);
    expect(texts).toContain(prompt);
    expect(texts).toContain("Loading branches...");
    expect(app.accessibility(selector("loading-status"))?.name).toBe("main");
    expect(app.layout(selector("full-width"))?.width).toBe(320);
    expect(app.layout(selector("narrow"))?.width).toBe(160);
  });

  test("outside a git repository the note shows under the trigger, once per such state", async () => {
    const app = await openUnit("multirun-branch-selector");
    expect(app.texts().filter((text) => text === "Not in a git repository.").length).toBe(2);
  });

  test("disabled triggers reject presses, and Tab skips them", async () => {
    const app = await openUnit("multirun-branch-selector");
    for (const stateID of disabled) {
      await expect(app.press(`id:${stateID}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.accessibility(`id:${stateID}`)?.expanded).toBe(false);
    }
    for (let tab = 0; tab < 7; tab++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(selector("full-width"))?.expanded).toBe(true);
  });

  test("missing and stale values report the root, main, master or the first remote branch once", async () => {
    const app = await openUnit("multirun-branch-selector");
    const calls = multirunBranchSelectorStates.flatMap(({ id: stateID, defaultBranch }) => defaultBranch ? [`${stateID}:onChange:${defaultBranch}`] : []);
    await app.waitUntil(() => calls.every((call) => probeCount(app, call) > 0));
    expect(app.storage()[PROBE_KEY].trim().split("\n").sort()).toEqual(calls.sort());
  });

  test("a press opens the listbox; its options use short names and report full branch values", async () => {
    const app = await openUnit("multirun-branch-selector");
    await app.press(selector("base"));
    expect(app.accessibility(selector("base"))?.expanded).toBe(true);
    expect(app.accessibility("role:listbox")?.role).toBe("listbox");
    expect(app.texts()).toContain("Local branches");
    expect(app.texts()).toContain("Remote branches");
    for (const name of ["develop", "feature/parallel-runs", "main", "origin/main", "origin/release/1.4"]) {
      expect(app.accessibility(`role:option[${name}]`)).toMatchObject({ name, disabled: false, selected: name === "main" });
    }
    expect(app.count(selector("base-separator-1"))).toBe(1);
    await app.press(selector("base-item-remotes/origin/main"));
    expect(probeCount(app, `${id("base")}:onChange:remotes/origin/main`)).toBe(1);
    expect(app.accessibility(selector("base"))).toMatchObject({ name: "remotes/origin/main", expanded: false });
  });

  test("single groups have no separator and long branch names remain single options", async () => {
    const app = await openUnit("multirun-branch-selector");
    for (const [suffix, item, group] of [
      ["local-only", "feature/local", "Local branches"],
      ["remote-only", "remotes/origin/main", "Remote branches"],
    ]) {
      await app.press(selector(suffix));
      await app.waitFor(selector(`${suffix}-item-${item}`));
      expect(app.texts()).toContain(group);
      expect(app.count(selector(`${suffix}-group-1`))).toBe(0);
      expect(app.count(selector(`${suffix}-separator-1`))).toBe(0);
      await app.keyboard.press("escape");
      await app.waitFor(selector(`${suffix}-item-${item}`), { state: "gone" });
    }
    await app.press(selector("long"));
    expect(app.accessibility(`role:option[${LONG_BRANCH}]`)).toMatchObject({ name: LONG_BRANCH, selected: true });
  });

  test("hover highlights the trigger and options without opening or choosing them", async () => {
    const app = await openUnit("multirun-branch-selector");
    const trigger = selector("base");
    const triggerFill = app.viewStyle(trigger)?.backgroundColor;
    await app.hover(trigger);
    expect(app.viewStyle(trigger)?.backgroundColor).not.toBe(triggerFill);
    expect(app.accessibility(trigger)?.expanded).toBe(false);
    await app.press(trigger);
    const item = selector("base-item-develop");
    const restingFill = app.viewStyle(item)?.backgroundColor ?? null;
    await app.hover(item);
    expect(app.viewStyle(item)?.backgroundColor).not.toBe(restingFill);
    expect(app.accessibility("role:option[develop]")?.selected).toBe(false);
    expect(probeCount(app, `${id("base")}:onChange:develop`)).toBe(0);
  });

  test("Escape closes without choosing and returns keyboard focus to the trigger", async () => {
    const app = await openUnit("multirun-branch-selector");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.accessibility(selector("base"))?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.accessibility(selector("base"))?.expanded).toBe(false);
    expect(app.storage()[PROBE_KEY]?.includes(`${id("base")}:onChange`) ?? false).toBe(false);
    await app.keyboard.press("space");
    expect(app.accessibility(selector("base"))?.expanded).toBe(true);
  });

  test("Tab reaches the first trigger, arrows navigate the open list and Return commits the highlighted option", async () => {
    const app = await openUnit("multirun-branch-selector");
    await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(selector("base"))?.expanded).toBe(true);
    await app.keyboard.press("home");
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("arrowup");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id("base")}:onChange:feature/parallel-runs`)).toBe(1);
    expect(app.accessibility(selector("base"))).toMatchObject({ name: "feature/parallel-runs", expanded: false });
  });

  test("changing locale draws Arabic prompts, status and groups without changing the branch names", async () => {
    const app = await openUnit("multirun-branch-selector");
    await app.press(selector("arabic"));
    await app.waitFor(selector("arabic-ready"));
    expect(app.accessibility(selector("rtl"))).toMatchObject({ name: "اختر الفرع المصدر…", disabled: true });
    expect(app.texts()).toContain("ليس ضمن مستودع Git.");
    await app.press(selector("base"));
    expect(app.texts()).toContain("الفروع المحلية");
    expect(app.texts()).toContain("الفروع البعيدة");
    expect(app.accessibility("role:option[origin/main]")?.name).toBe("origin/main");
  });
});
