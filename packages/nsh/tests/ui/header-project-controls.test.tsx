import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import type { OpenChamberProjectAction } from "@/lib/openchamberConfig";

import { PROBE_KEY } from "../../harness/probe";
import { autoDiscoverAction, headerActions, headerProjectControlsStates, PREVIEW_URL, WORKTREE_DIRECTORY } from "../../src/ui/header-project-controls.states";
import reactDark from "../../units/header-project-controls/react.dark.layout.json";
import reactLight from "../../units/header-project-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceDump } from "../helpers/reference-a";

const unit = "header-project-controls";
const id = (name: string) => `${unit}-${name}`;
const selector = (name: string) => `id:${id(name)}`;
const call = (verb: string, state: string, action: OpenChamberProjectAction) => `${verb}:${id(state)}:${JSON.stringify(action)}`;
const auto = autoDiscoverAction("Auto-discover dev server");
const [dev, build, verify] = headerActions;
const menuItem = (state: string, action: { id: string }) => `${state}-action-${action.id}`;
const previewName = "Open Preview";

async function focusInitialAction(app: App) {
  for (let step = 0; step < 2 && !app.shows(selector("idle-tooltip")); step++) {
    await app.keyboard.press("tab");
  }
  await app.waitFor(selector("idle-tooltip"));
}

describe("HeaderProjectControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each populated and empty frame has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const { nodes }: ReferenceDump = react;
      for (const state of headerProjectControlsStates) {
        const ids = [`${state.id}-frame`];
        if (state.available && !state.noRunner && state.shown) ids.push(state.id);
        else expect(app.count(`id:${state.id}`)).toBe(0);
        if (state.previewUrl) ids.push(`${state.id}-preview`);
        for (const testID of ids) {
          const expected = nodes.find((node) => node.testID === testID);
          if (!expected) throw new Error(`Missing React measurement for ${testID}`);
          if (expected.bounds.height === 0) {
            // A view without a size has no frame here.
            expect(app.layout(`id:${testID}`)).toBeNull();
            continue;
          }
          expect(app.count(`id:${testID}`)).toBe(1);
          expectReactBox({
            id: expected?.testID, height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("the runner's default, auto-discovery and supplied run statuses name the button", async () => {
    const app = await openUnit(unit);
    for (const [state, name] of [
      ["idle", "Run Dev server"],
      ["running", "Stop Dev server"],
      ["waiting", "Stop Auto-discover dev server"],
      ["auto", "Auto-discover dev server"],
      ["narrow", `Run ${build.name}`],
      ["rtl", `Stop ${verify.name}`],
      ["controls", "Run Dev server"],
    ]) {
      expect(app.accessibility(selector(state))).toMatchObject({ role: "button", name });
      expect(app.accessibility(selector(state))?.disabled).not.toBe(true);
    }
    await app.press(selector("idle"));
    expect(probeCount(app, call("toggle", "idle", dev))).toBe(1);
    expect(probeCount(app, call("select", "idle", dev))).toBe(0);
    await app.press(selector("auto"));
    expect(probeCount(app, call("toggle", "auto", auto))).toBe(1);
    await app.press(selector("waiting"));
    expect(probeCount(app, call("toggle", "waiting", auto))).toBe(1);
  });

  test("loading and stopping buttons are disabled without disabling their menu items", async () => {
    const app = await openUnit(unit);
    for (const [state, action, name] of [
      ["stopping", dev, "Stop Dev server"], ["loading", verify, `Run ${verify.name}`],
    ] as const) {
      expect(app.accessibility(selector(state))).toMatchObject({ role: "button", name, disabled: true });
      await app.press(selector(state)).catch(() => undefined);
      expect(probeCount(app, call("toggle", state, action))).toBe(0);
    }
    await app.rightClick(selector("stopping"));
    await app.waitFor(selector("stopping-add"));
    expect(app.accessibility(selector("stopping-add"))?.disabled).not.toBe(true);
  });

  test("preview uses its run directory and announced URL and does not toggle the action", async () => {
    const app = await openUnit(unit);
    const trigger = selector("running-preview");
    expect(app.accessibility(trigger)).toMatchObject({ role: "button", name: previewName });
    expect(app.accessibility(trigger)?.disabled).not.toBe(true);
    expect(probeCount(app, `preview:${WORKTREE_DIRECTORY}:${PREVIEW_URL}`)).toBe(0);
    for (const state of ["idle", "running-no-preview", "waiting"]) {
      expect(app.count(selector(`${state}-preview`))).toBe(0);
    }
    await app.hover(trigger);
    await app.waitFor(selector("running-preview-tooltip"));
    expect(app.texts()).toContain(previewName);
    await app.press(trigger);
    expect(probeCount(app, `preview:${WORKTREE_DIRECTORY}:${PREVIEW_URL}`)).toBe(1);
    expect(probeCount(app, call("toggle", "running", dev))).toBe(0);
  });

  test("shows RUN, STOP and RUN again as the runner updates the same action", async () => {
    const app = await openUnit(unit);
    for (const [before, after, count] of [
      ["Run Dev server", "Stop Dev server", 1],
      ["Stop Dev server", "Run Dev server", 2],
      ["Run Dev server", "Stop Dev server", 3],
    ] as const) {
      expect(app.accessibility(selector("lifecycle"))?.name).toBe(before);
      await app.press(selector("lifecycle"));
      expect(app.accessibility(selector("lifecycle"))?.name).toBe(after);
      expect(probeCount(app, call("toggle", "lifecycle", dev))).toBe(count);
    }
    expect(probeCount(app, `observe:${id("lifecycle")}`)).toBe(1);
    expect(probeCount(app, `release:${id("lifecycle")}`)).toBe(0);
  });

  test("a missing runner, unavailable runner or missing action leaves its frame empty", async () => {
    const app = await openUnit(unit);
    for (const state of ["missing-runner", "unavailable", "no-action"]) {
      // An empty frame takes no room, so it has no box at all.
      expect(app.layout(selector(`${state}-frame`))).toBeNull();
      expect(app.count(selector(state))).toBe(0);
    }
    expect(probeCount(app, `observe:${id("missing-runner")}`)).toBe(0);
    expect(probeCount(app, `observe:${id("unavailable")}`)).toBe(1);
    expect(probeCount(app, `observe:${id("no-action")}`)).toBe(1);
  });

  test("leaving the project removes the controls and releases observation once", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(selector("controls"))?.name).toBe("Run Dev server");
    await app.press(selector("scope"));
    expect(app.count(selector("controls"))).toBe(0);
    expect(probeCount(app, `release:${id("controls")}`)).toBe(1);
    expect(app.accessibility(selector("idle"))?.name).toBe("Run Dev server");
    expect(probeCount(app, `release:${id("idle")}`)).toBe(0);
    await app.press(selector("scope"));
    expect(app.accessibility(selector("controls"))?.name).toBe("Run Dev server");
    expect(probeCount(app, `observe:${id("controls")}`)).toBe(2);
  });

  test("a supplied selection survives the action button unmounting and mounting again", async () => {
    const app = await openUnit(unit);
    await app.rightClick(selector("controls"));
    const autoItem = selector(menuItem("controls", auto));
    await app.waitFor(autoItem);
    await app.press(autoItem);
    expect(probeCount(app, call("select", "controls", auto))).toBe(1);
    expect(probeCount(app, call("toggle", "controls", auto))).toBe(1);
    await app.waitUntil(() => app.count(autoItem) === 0);
    await app.press(selector("scope"));
    expect(app.count(selector("controls"))).toBe(0);
    await app.press(selector("scope"));
    expect(app.accessibility(selector("controls"))?.name).toBe(auto.name);
  });

  test("the menu follows runner order and delegates the complete selected action exactly once", async () => {
    const app = await openUnit(unit);
    await app.rightClick(selector("idle"));
    await app.waitFor(selector("idle-add"));
    let previousY = app.layout(selector("idle-add"))!.y;
    for (const [action, name] of [[dev, dev.name], [build, `${build.name} repo`], [verify, verify.name], [auto, auto.name]] as const) {
      const item = selector(menuItem("idle", action));
      expect(app.accessibility(item)).toMatchObject({ role: "menuitem", name });
      expect(app.accessibility(item)?.disabled).not.toBe(true);
      const y = app.layout(item)!.y;
      expect(y).toBeGreaterThan(previousY);
      previousY = y;
    }
    await app.press(selector(menuItem("idle", build)));
    await app.waitFor(selector("idle-add"), { state: "gone" });
    expect(probeCount(app, call("select", "idle", build))).toBe(1);
    expect(probeCount(app, call("toggle", "idle", build))).toBe(1);
    expect(probeCount(app, call("toggle", "idle", dev))).toBe(0);
    const calls = app.storage()[PROBE_KEY].split("\n");
    expect(calls.indexOf(call("select", "idle", build))).toBeLessThan(calls.indexOf(call("toggle", "idle", build)));
    expect(app.accessibility(selector("idle"))?.name).toBe(`Run ${build.name}`);
  });

  test("the running menu exposes the agent badge; the empty menu still opens settings", async () => {
    const app = await openUnit(unit);
    await app.rightClick(selector("running"));
    await app.waitFor(selector(menuItem("running", dev)));
    expect(app.accessibility(selector(menuItem("running", dev)))).toMatchObject({
      role: "menuitem", name: "Dev server by agent",
    });
    expect(app.texts()).toContain("by agent");
    await app.keyboard.press("escape");
    await app.waitFor(selector("running-add"), { state: "gone" });
    await app.rightClick(selector("empty-menu"));
    const add = selector("empty-menu-add");
    await app.waitFor(add);
    expect(app.accessibility(add)).toMatchObject({ role: "menuitem", name: "Add new action" });
    for (const action of [...headerActions, auto]) expect(app.count(selector(menuItem("empty-menu", action)))).toBe(0);
    await app.press(add);
    await app.waitFor(add, { state: "gone" });
    expect(probeCount(app, `settings:${id("empty-menu")}`)).toBe(1);
    expect(probeCount(app, call("toggle", "empty-menu", dev))).toBe(0);
  });

  test("hover shows the runner's name, agent origin and the default shortcut; unassigning omits the shortcut", async () => {
    const app = await openUnit(unit);
    await app.hover(selector("running"));
    await app.waitFor(selector("running-tooltip"));
    expect(app.texts()).toContain("Stop Dev server");
    expect(app.texts()).toContain("Started by the agent");
    expect(app.texts()).toContain("All actions");
    expect(app.texts()).toContain("⌘ + ⌥ + R");
    await app.press(selector("unassign"));
    await app.hover(selector("idle"));
    await app.waitFor(selector("idle-tooltip"));
    // The first hint fades out while the next one opens.
    await app.waitFor(selector("running-tooltip"), { state: "gone" });
    expect(app.texts()).toContain("Run Dev server");
    expect(app.texts()).not.toContain("Started by the agent");
    expect(app.texts()).not.toContain("⌘ + ⌥ + R");
  });

  test("the fixture can switch the action and menu labels to Ukrainian", async () => {
    const app = await openUnit(unit);
    await app.press(selector("language"));
    await app.waitFor(selector("language-ready"));
    expect(app.accessibility(selector("running-preview"))?.name).toBe("Відкрити Preview");
    await app.hover(selector("running"));
    await app.waitFor(selector("running-tooltip"));
    expect(app.texts()).toContain("Усі дії");
    expect(app.texts()).toContain("Запустив агент");
  });

  test("keyboard focus opens the action hint and invokes the focused action with Enter and Space", async () => {
    const app = await openUnit(unit);
    await focusInitialAction(app);
    await app.keyboard.press("enter");
    expect(probeCount(app, call("toggle", "idle", dev))).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, call("toggle", "idle", dev))).toBe(2);
  });

  test("Tab moves from the first action to the preview, which Enter opens once", async () => {
    const app = await openUnit(unit);
    await focusInitialAction(app);
    await app.keyboard.press("tab");
    await app.waitFor(selector("running-preview-tooltip"));
    expect(app.shows(selector("idle-tooltip"))).toBe(false);
    await app.keyboard.press("enter");
    expect(probeCount(app, `preview:${WORKTREE_DIRECTORY}:${PREVIEW_URL}`)).toBe(1);
    expect(probeCount(app, call("toggle", "running", dev))).toBe(0);
  });

  test("Shift+F10 opens the context menu; Escape cancels and keyboard navigation selects an action", async () => {
    const app = await openUnit(unit);
    await focusInitialAction(app);
    await app.keyboard.press("shift+f10");
    await app.waitFor(selector("idle-add"));
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(selector("idle-add")) === 0);
    expect(probeCount(app, `settings:${id("idle")}`)).toBe(0);
    expect(probeCount(app, call("toggle", "idle", dev))).toBe(0);
    await app.keyboard.press("shift+f10");
    await app.waitFor(selector("idle-add"));
    await app.wait(400);
    await app.keyboard.press("home");
    await app.keyboard.press("down");
    await app.waitUntil(() => !!app.viewStyle(selector(menuItem("idle", dev)))?.backgroundColor);
    await app.keyboard.press("ctrl+n");
    await app.waitUntil(() => !!app.viewStyle(selector(menuItem("idle", build)))?.backgroundColor);
    await app.keyboard.press("ctrl+p");
    await app.waitUntil(() => !!app.viewStyle(selector(menuItem("idle", dev)))?.backgroundColor);
    await app.keyboard.press("up");
    await app.waitUntil(() => !!app.viewStyle(selector("idle-add"))?.backgroundColor);
    await app.wait(400);
    await app.keyboard.press("end");
    await app.waitUntil(() => !!app.viewStyle(selector(menuItem("idle", auto)))?.backgroundColor);
    await app.keyboard.press("enter");
    await app.waitFor(selector("idle-add"), { state: "gone" });
    expect(probeCount(app, call("select", "idle", auto))).toBe(1);
    expect(probeCount(app, call("toggle", "idle", auto))).toBe(1);
    expect(app.accessibility(selector("idle"))?.name).toBe(auto.name);
  });
});
