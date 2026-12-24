import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { workStatusExtensionSectionStates } from "../../src/ui/work-status-extension-section.states";
import reactDark from "../../units/work-status-extension-section/react.dark.layout.json";
import reactLight from "../../units/work-status-extension-section/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const UNIT = "work-status-extension-section";
const CLOCK = "id:ext-section-folded-toggle";
const CLOCK_BODY = "id:ext-section-folded-body";
const REFRESH = "id:ext-section-folded-controls-refresh";
const MODE = "id:ext-section-below-controls-mode";
const full = "role:menuitemradio[Full]";
const short = "role:menuitemradio[Short]";
const count = (app: App, event: string) => probeCount(app, `ext-section-folded:post:${event}`);

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches React's rendered sections, bodies, heights and fills in ${scheme}`, async () => {
    const app = await openUnit(UNIT, { colorScheme: scheme });
    const nodes: Array<{ testID: string; text: string | null }> = react.nodes;
    const ids = nodes.map((node) => node.testID);
    for (const { id, title, absent, storedExpanded, props } of workStatusExtensionSectionStates) {
      const open = !absent && (storedExpanded ?? props.guest.statusDefaultExpanded ?? true);
      for (const [part, shown] of [[`${id}-frame`, true], [id, !absent], [`${id}-toggle`, !absent], [`${id}-body`, open]] as const) {
        expect({ id: part, inReact: ids.includes(part), inNative: app.count(`id:${part}`) }).toEqual({
          id: part, inReact: shown, inNative: shown && !(absent && part.endsWith("-frame")) ? 1 : 0,
        });
      }
      if (!absent) {
        expect(app.accessibility(`id:${id}-toggle`)).toMatchObject({ role: "button", name: title, expanded: open, disabled: false });
      }
    }
    const invalid = ["ext-section-invalid-frame", "ext-section-invalid", "ext-section-invalid-body"];
    // This notice wraps, and the test host's letters take another number of lines than React's.
    const notice = expectReactHeightAroundLines(app, react.nodes, "ext-section-invalid-body", { lines: [16] });
    for (const id of invalid.slice(0, 2)) expectReactHeightAroundLines(app, react.nodes, id, { inside: [notice] });
    for (const id of invalid) expect({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }).toEqual({ id, fill: null });
    expectHeightsAndFills(app, react, ids.filter((id) => id.startsWith("ext-section-") && !invalid.includes(id)));
    expect(app.texts()).toContain("Services");
    expectReactTexts(app, nodes);
  });
}

test("shows reading, empty, failed and translated results, and keeps frame height within React's bounds", async () => {
  const app = await openUnit(UNIT);
  expect(app.shows("id:ext-section-inline-body >> text:10:15")).toBe(true);
  expect(app.texts().join("")).toContain("Reading\u00a0");
  expect(app.shows("id:ext-section-stored-open-body >> text:Nothing to show yet")).toBe(true);
  expect(app.texts()).toContain("The extension's service sent something the app can't show.");
  expect(app.texts()).toContain("The extension's service didn't answer.");
  expect(app.texts()).toContain("This panel failed to load.");
  expect(app.shows("id:ext-section-rtl-body >> text:الوقت")).toBe(true);
  expect(app.accessibility("id:ext-section-rtl-controls-rescan")).toMatchObject({ role: "button", name: "تحديث", disabled: false });
  expect(app.layout("id:ext-section-rtl-controls-rescan")?.height).toBe(36);

  for (const [variant, height] of [["frame", 140], ["frame-default", 120], ["frame-min", 24], ["frame-max", 480]] as const) {
    expect(app.layout(`id:ext-section-${variant}-body`)?.height).toBe(height);
  }
  const board = "id:ext-section-frame-toggle";
  await app.press(board);
  expect(app.count("id:ext-section-frame-body")).toBe(0);
  expect(app.accessibility(board)?.description ?? null).toBeNull();
  await app.press(board);
  expect(app.layout("id:ext-section-frame-body")?.height).toBe(140);

  await app.press("id:ext-section-rtl-toggle");
  expect(app.accessibility("id:ext-section-rtl-toggle")).toMatchObject({ name: "الخدمات", expanded: false });
  expect(app.count("id:ext-section-rtl-body")).toBe(0);
});

test("reports the exact presence value for missing and empty project directories", async () => {
  const app = await openUnit(UNIT);
  for (const id of ["ext-section-needs-project", "ext-section-empty-project"]) {
    expect(app.count(`id:${id}`)).toBe(0);
    expect(probeCount(app, `${id}:presence:ext:${id}:false`)).toBe(1);
    expect(probeCount(app, `${id}:presence:ext:${id}:true`)).toBe(0);
  }
  expect(probeCount(app, "ext-section-inline:presence:ext:ext-section-inline:true")).toBe(1);
});

test("the disclosure keeps keyboard focus and describes the last open read only while folded", async () => {
  const app = await openUnit(UNIT);
  expect(app.accessibility(CLOCK)?.description ?? null).toBeNull();
  expect(app.count(CLOCK_BODY)).toBe(0);
  await app.hover(CLOCK);
  expect(app.accessibility(CLOCK)?.expanded).toBe(false);
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.accessibility(CLOCK)).toMatchObject({ name: "Clock", expanded: true });
  expect(app.shows(`${CLOCK_BODY} >> text:Time`)).toBe(true);
  expect(app.accessibility(CLOCK)?.description ?? null).toBeNull();
  await app.keyboard.press("space");
  expect(app.accessibility(CLOCK)).toMatchObject({ expanded: false, description: "UTC 10:15" });
  expect(app.count(CLOCK_BODY)).toBe(0);
  expect(app.count(REFRESH)).toBe(0);
});

test("a refresh dispatches the exact event once and stays disabled until the action finishes", async () => {
  const app = await openUnit(UNIT, {}, { live: "true" });
  await app.press(CLOCK);
  expect(app.accessibility(REFRESH)).toMatchObject({ role: "button", name: "Refresh", disabled: false });
  await app.press(REFRESH);
  expect(app.accessibility(CLOCK)?.expanded).toBe(true);
  expect(app.accessibility(REFRESH)?.disabled).toBe(true);
  await expect(app.press(REFRESH)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(count(app, '{"id":"refresh"}')).toBe(1);
  await app.press("id:locale");
  await app.waitUntil(() => !app.texts().includes("This panel failed to load."));
  expect(app.accessibility(REFRESH)?.disabled).toBe(true);
  await app.press("id:finish");
  await app.waitUntil(() => app.accessibility(REFRESH)?.disabled === false);
  expect(count(app, '{"id":"refresh"}')).toBe(1);
});

test("below-header controls have independent names, skip the disabled button and dispatch the selected value", async () => {
  const app = await openUnit(UNIT);
  const locked = "id:ext-section-below-controls-locked";
  const reload = "id:ext-section-below-controls-reload";
  expect(app.accessibility(locked)).toMatchObject({ role: "button", name: "Locked", disabled: true });
  expect(app.accessibility(reload)).toMatchObject({ role: "button", name: "Reload", disabled: false });
  await expect(app.press(locked)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(probeCount(app, 'ext-section-below:post:{"id":"locked"}')).toBe(0);
  // A press leaves the keyboard focus alone in the test host: walk to Reload, past the three headers above it and Refresh.
  for (let stop = 0; stop < 5; stop++) await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(probeCount(app, 'ext-section-below:post:{"id":"reload"}')).toBe(1);

  expect(app.accessibility(MODE)).toMatchObject({ role: "button", name: "Mode: Short", disabled: false });
  await app.keyboard.press("tab");
  await app.keyboard.press("down");
  await app.waitFor(short);
  expect(app.accessibility(short)).toMatchObject({ role: "menuitemradio", name: "Short", checked: "true", disabled: false });
  expect(app.accessibility(full)).toMatchObject({ role: "menuitemradio", name: "Full", checked: "false", disabled: false });
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(full) === 0);
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.count(full) === 1);
  await app.press(full);
  await app.waitUntil(() => app.accessibility(MODE)?.name === "Mode: Full");
  expect(probeCount(app, 'ext-section-below:post:{"id":"mode","value":"full"}')).toBe(1);
});

test("a failed refresh leaves the last reading visible with its error", async () => {
  const app = await openUnit(UNIT);
  const body = "id:ext-section-stale-body";
  expect(app.shows(`${body} >> text:10:15`)).toBe(true);
  expect(app.texts().filter((text) => text === "The extension's service didn't answer.")).toHaveLength(1);
  await app.press("id:ext-section-stale-controls-retry");
  await app.waitUntil(() => app.texts().filter((text) => text === "The extension's service didn't answer.").length === 2);
  expect(app.shows(`${body} >> text:10:15`)).toBe(true);
  expect(probeCount(app, 'ext-section-stale:post:{"id":"retry"}')).toBe(1);
});

test("folded results ignore late samples and clear when a successful read has no summary or changes scope", async () => {
  const app = await openUnit(UNIT, {}, { live: "true" });
  const description = () => app.accessibility(CLOCK)?.description ?? null;
  await app.press(CLOCK);
  await app.press(CLOCK);
  expect(description()).toBe("UTC 10:15");
  await app.press("id:clear");
  expect(description()).toBe("UTC 10:15");
  expect(app.count(CLOCK_BODY)).toBe(0);
  await app.press(CLOCK);
  expect(app.shows(`${CLOCK_BODY} >> text:New sample`)).toBe(true);
  await app.press(CLOCK);
  expect(description()).toBeNull();
});

for (const scope of ["directory", "session"] as const) {
  test(`changing ${scope} clears the remembered summary without reopening`, async () => {
    const app = await openUnit(UNIT, {}, { live: "true" });
    await app.press(CLOCK);
    await app.press(CLOCK);
    expect(app.accessibility(CLOCK)?.description).toBe("UTC 10:15");
    await app.press(`id:${scope}`);
    expect(app.accessibility(CLOCK)).toMatchObject({ expanded: false });
    expect(app.accessibility(CLOCK)?.description ?? null).toBeNull();
    expect(app.count(CLOCK_BODY)).toBe(0);
    await app.press("id:hide");
    expect(app.count(CLOCK)).toBe(0);
    expect(probeCount(app, "ext-section-folded:presence:ext:ext-section-folded:false")).toBeGreaterThan(0);
  });
}
