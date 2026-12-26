import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { terminalViewportStates } from "../../src/ui/terminal-viewport.states";
import interactions from "../../units/terminal-viewport/interactions.json";
import reactDark from "../../units/terminal-viewport/react.dark.layout.json";
import reactLight from "../../units/terminal-viewport/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "terminal-viewport";
const id = (state: string, suffix = "") => `id:${unit}-${state}${suffix}`;
const action = (app: App, name: string) => app.press(id(`action-${name}`));
const opened = (app: App, state: string) => app.waitFor(id(state, "-paste"));
const gone = (app: App, state: string) => app.waitFor(id(state, "-paste"), { state: "gone" });
const pasteCount = (app: App, text: string) => probeCount(app, `paste:${JSON.stringify(text)}`);
const sentInput = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => (
  call.startsWith("paste:\"") || call.startsWith("input:")
));
const clockOf = (app: App) => {
  if (!app.clock) throw new Error("Terminal test requires the manual clock");
  return app.clock;
};

async function contract(state = "empty", options: Omit<OpenOptions, "host"> = {}) {
  const app = await openUnit(unit, { clock: {}, ...options }, { contract: state });
  await clockOf(app).runFor(2000);
  await app.waitUntil(() => probeCount(app, "surface:create") === 1);
  return app;
}

const keys = new Map([
  ["ArrowDown", "down"],
  ["ArrowUp", "up"],
  ["Control+n", "ctrl+n"],
  ["Control+p", "ctrl+p"],
  ["Escape", "escape"],
]);

async function play(app: App, name: string) {
  const sequence = interactions.find((entry) => entry.id === `${unit}-${name}`);
  if (!sequence) throw new Error(`Missing terminal interaction: ${name}`);
  for (const step of sequence.steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if (step.hover) await app.hover(`id:${step.hover}`);
    if (step.key) await app.keyboard.press(keys.get(step.key) ?? step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("TerminalViewport", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all terminal frames have React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = terminalViewportStates.flatMap(({ id: name }) => [name, `${name}-frame`, `${name}-open`]);
      for (const name of ids) expect(react.nodes.some((node: { testID: string }) => node.testID === name)).toBe(true);
      expectHeightsAndFills(app, react, ids);
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("makes the current output selection and its one-based range available, then copies it once", async () => {
    const app = await contract("output");
    await action(app, "selection");
    expect(probeCount(app, "selection:/home/projects/openchamber:2-4")).toBe(1);
    await play(app, "selected-menu");
    expect(app.accessibility(id("output", "-copy"))).toMatchObject({ role: "menuitem", label: "Copy", disabled: false });
    expect(app.accessibility(id("output", "-paste"))).toMatchObject({ role: "menuitem", label: "Paste" });
    await app.keyboard.press("escape");
    await gone(app, "output");
    await play(app, "copy-action");
    await app.waitUntil(() => app.clipboard() === "/home/projects/openchamber");
    await gone(app, "output");
    expect(probeCount(app, "surface:create")).toBe(1);
    expect(probeCount(app, "surface:dispose")).toBe(0);
  });

  test("disables Copy and pastes once through the active surface", async () => {
    const app = await contract("empty", { clipboard: "echo hello\n" });
    await play(app, "empty-menu");
    expect(app.accessibility(id("empty", "-copy"))).toMatchObject({ role: "menuitem", label: "Copy", disabled: true });
    await app.press(id("empty", "-copy")).catch(() => undefined);
    expect(app.clipboard()).toBe("echo hello\n");
    expect(app.shows(id("empty", "-paste"))).toBe(true);
    await app.keyboard.press("escape");
    await gone(app, "empty");
    await play(app, "paste-action");
    await gone(app, "empty");
    expect(probeCount(app, "paste:start")).toBe(1);
    expect(pasteCount(app, "echo hello\n")).toBe(1);
    await play(app, "keyboard-paste");
    await gone(app, "empty");
    expect(probeCount(app, "paste:start")).toBe(2);
    expect(pasteCount(app, "echo hello\n")).toBe(2);
  });

  test("right-click opens the desktop menu and the navigation keys move between items", async () => {
    const app = await contract("output");
    // The browser gives the terminal's field its textbox role. Naming the role here as well wraps it in a second, unnamed textbox.
    const input = `${id("output")} >> label:Terminal input`;
    expect(app.count(input)).toBe(1);
    expect(app.accessibility(input)?.role).toBeUndefined();
    await app.rightClick(id("output"));
    await opened(app, "output");
    await app.keyboard.press("escape");
    await gone(app, "output");
    await play(app, "keyboard-paste-highlight");
    const focusBefore = probeCount(app, "surface:focus");
    await app.keyboard.press("enter");
    await gone(app, "output");
    expect(probeCount(app, "paste:start")).toBe(1);
    await app.waitUntil(() => probeCount(app, "surface:focus") === focusBefore + 1);
    await play(app, "menu-escape");
    await gone(app, "output");
    await app.waitUntil(() => probeCount(app, "surface:focus") === focusBefore + 2);
    expect(probeCount(app, "paste:start")).toBe(1);
  });

  test("both arrow and Control navigation keys move the highlight in either direction", async () => {
    const app = await contract("output");
    await app.rightClick(id("output"));
    await opened(app, "output");
    const lit = (part: string) => Boolean(app.viewStyle(id("output", `-${part}`))?.backgroundColor);
    for (const [key, part] of [["down", "copy"], ["down", "paste"], ["up", "copy"], ["ctrl+n", "paste"], ["ctrl+p", "copy"]]) {
      await app.keyboard.press(key);
      await app.waitUntil(() => lit(part));
    }
  });

  test("keeps the menu out of touch and application-owned context clicks", async () => {
    const app = await openUnit(unit);
    for (const [state, interaction] of [["touch", "touch-menu-blocked"], ["narrow", "app-menu-blocked"]] as const) {
      await play(app, interaction);
      expect(app.shows(id(state, "-paste"))).toBe(false);
    }
    const tracked = await contract("narrow");
    const settle = () => clockOf(tracked).runFor(1000);
    await tracked.press(id("narrow", "-override"));
    await settle();
    await opened(tracked, "narrow");
    await tracked.keyboard.press("escape");
    await settle();
    await gone(tracked, "narrow");
    await tracked.rightClick(id("narrow"));
    expect(tracked.shows(id("narrow", "-paste"))).toBe(false);
    await tracked.press(id("narrow", "-override"));
    await settle();
    await opened(tracked, "narrow");
    await tracked.keyboard.press("escape");
    await settle();
    await gone(tracked, "narrow");
  });

  // The test host gives a right click no modifier key, so this one waits for that.
  test.todo("a right click with Control opens the menu over an application that reads the mouse");

  test("shows the same menu translated in the RTL frame", async () => {
    const app = await openUnit(unit);
    await play(app, "rtl-menu");
    expect(app.accessibility(id("rtl", "-copy"))).toMatchObject({ role: "menuitem", label: "نسخ" });
    expect(app.accessibility(id("rtl", "-paste"))).toMatchObject({ role: "menuitem", label: "لصق" });
  });

  test("keeps the latest PRIMARY write and waits for it before middle-click reads", async () => {
    const app = await contract();
    for (const step of ["primary-first", "primary-second", "primary-latest", "primary-clear", "primary-middle"]) {
      await action(app, step);
    }
    expect(probeCount(app, "primary:write:first")).toBe(1);
    expect(probeCount(app, "primary:write:latest")).toBe(0);
    expect(probeCount(app, "primary:read")).toBe(0);
    await action(app, "primary-finish");
    await app.waitUntil(() => pasteCount(app, "latest") === 1);
    expect(probeCount(app, "primary:write:second")).toBe(0);
    expect(probeCount(app, "primary:write:latest")).toBe(1);
    expect(probeCount(app, "primary:read")).toBe(1);
  });

  for (const boundary of ["switch", "hide", "unmount"]) {
    test(`drops a pending clipboard read after ${boundary}`, async () => {
      const app = await contract();
      await action(app, "pending");
      await play(app, "paste-action");
      expect(probeCount(app, "paste:start")).toBe(1);
      await action(app, boundary);
      if (boundary === "hide") await action(app, "show");
      await action(app, "finish-read");
      expect(pasteCount(app, "late clipboard")).toBe(0);
    });
  }

  test("uses the touch controller for paste and fit", async () => {
    const app = await contract("touch", { clipboard: "echo from the toolbar" });
    await action(app, "controller-paste");
    expect(pasteCount(app, "echo from the toolbar")).toBe(1);
    await action(app, "controller-fit");
    expect(probeCount(app, "surface:fit")).toBe(1);
    expect(probeCount(app, "surface:refresh")).toBe(1);
  });

  test("reports denied desktop and touch paste without writing input", async () => {
    const desktop = await contract();
    await action(desktop, "denied");
    await play(desktop, "paste-action");
    expect(desktop.texts()).toContain("Could not read the clipboard. Use the paste keyboard shortcut.");
    expect(sentInput(desktop)).toEqual([]);
    const touch = await contract("touch");
    await action(touch, "denied");
    await action(touch, "controller-paste");
    expect(touch.texts()).toContain("Could not read the clipboard.");
    expect(sentInput(touch)).toEqual([]);
  });

  test("replays the snapshot at its PTY size, appends live data and resets replacements in place", async () => {
    const app = await contract();
    expect(probeCount(app, "reset:initial-replay:94x56")).toBe(1);
    expect(probeCount(app, "write:next-replaytail-live")).toBe(1);
    await action(app, "append");
    expect(probeCount(app, "write:append-live")).toBe(1);
    await action(app, "replace");
    expect(probeCount(app, "reset:replace-replay:x")).toBe(1);
    await action(app, "tail");
    expect(probeCount(app, "write:append-live")).toBe(2);
    await action(app, "clear");
    expect(probeCount(app, "reset::x")).toBe(1);
    await action(app, "capped");
    expect(probeCount(app, "reset:capped:524288")).toBe(1);
    expect(probeCount(app, "surface:create")).toBe(1);
    expect(probeCount(app, "surface:dispose")).toBe(0);
  });

  test("reports the provisional grid before the bounded font wait and updates the surface in place", async () => {
    const app = await openUnit(unit, { clock: {} }, { contract: "hidden" });
    expect(probeCount(app, "provisional:100x30")).toBe(1);
    await clockOf(app).runFor(1999);
    expect(probeCount(app, "surface:create")).toBe(0);
    await clockOf(app).runFor(1);
    await app.waitUntil(() => probeCount(app, "surface:create") === 1);
    expect(probeCount(app, "surface:initially-visible:false")).toBe(1);
    expect(probeCount(app, "visible:false")).toBe(1);
    await action(app, "font");
    expect(probeCount(app, "font:monospace:18")).toBe(1);
    expect(probeCount(app, "theme:18,52,86")).toBe(1);
    await action(app, "show");
    expect(probeCount(app, "visible:true")).toBe(1);
    await action(app, "emit-input");
    await action(app, "emit-resize");
    expect(probeCount(app, "input:typed")).toBe(1);
    expect(probeCount(app, "resize:94x56")).toBe(1);
    expect(probeCount(app, "surface:create")).toBe(1);
    await action(app, "unmount");
    expect(probeCount(app, "surface:dispose")).toBe(1);
  });
});
