import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";
import { DEFAULT_PIN_LIST } from "@/lib/sidebarSections";

import { ENTER_DELAY_MS, ENTER_DURATION_MS } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import { mobilePinToSheetParts, mobilePinToSheetState, mobilePinToSheetStates } from "../../src/ui/mobile-pin-to-sheet.states";
import type { MobilePinToSheetState } from "../../src/ui/mobile-pin-to-sheet.states";
import interactions from "../../units/mobile-pin-to-sheet/interactions.json";
import reactDark from "../../units/mobile-pin-to-sheet/react.dark.layout.json";
import reactLight from "../../units/mobile-pin-to-sheet/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-pin-to-sheet";
const base = `${unit}-base`;
const enterTime = ENTER_DELAY_MS + ENTER_DURATION_MS + 50;

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

async function openState(state: MobilePinToSheetState, colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { width: state.width, colorScheme, clock: {} }, { state: state.id });
  if (state.open) {
    await app.waitFor("id:panel-close");
    await app.wait(enterTime);
  }
  return app;
}

function expectBox(app: App, id: string, expected: ReferenceNode) {
  expectReactBox({
    id,
    height: app.layout(`id:${id}`)?.height,
    fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
  }, { id, height: expected.bounds.height, fill: expected.background });
}

const expectedCalls = {
  opened: ["open"],
  keyboard: ["open", "close"],
  "space-opened": ["open"],
  "close-hover": [],
  dismissed: ["close"],
  backdrop: ["close"],
  "pin-default": ["close", "pin:default"],
  "pin-named": ["close", "pin:release"],
  "reopen-selected": ["close", "pin:default", "open"],
  "reselect-default": ["close"],
  "reselect-named": ["close"],
  unpinned: ["close", "unpin"],
  "new-list-request": ["close", "request-new-list"],
  "created-list": ["close", "request-new-list", "pin:created"],
};
const probes = new Set([...Object.values(expectedCalls).flat(), "action-before-close", "pin:triage"]);

describe("MobilePinToSheet", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    const nodes: readonly ReferenceNode[] = react.nodes;

    test(`the default fixture has React's heights, fills and text (${scheme})`, async () => {
      const app = await openState(mobilePinToSheetState(base), scheme);
      const ids = ["panel-sheet", "panel-header", "panel-content", `${base}-pinned`, `${base}-list-triage-row`];
      for (const id of ids) expect(nodes.some((node) => node.testID === id)).toBe(true);
      for (const expected of nodes) {
        expectBox(app, expected.testID, expected);
        if (expected.text) expect(app.texts()).toContain(expected.text);
      }
    });

    for (const state of mobilePinToSheetStates) {
      test(`${state.id} has React's row heights and selection fills (${scheme})`, async () => {
        const app = await openState(state, scheme);
        expect(app.shows("id:panel-sheet")).toBe(state.open);
        if (!state.open) return;

        const referenceRow = (id: string) => {
          const node = nodes.find((entry) => entry.testID === id);
          if (!node) throw new Error(`Missing reference row: ${id}`);
          return node;
        };
        const selected = state.current === DEFAULT_PIN_LIST ? "pinned" : `list-${state.current}`;
        for (const part of mobilePinToSheetParts(state)) {
          const id = `${state.id}-${part}`;
          expectBox(app, id, referenceRow(`${base}-pinned`));
          expectBox(app, `${id}-row`, referenceRow(`${base}-${part === selected ? "list-triage" : "pinned"}-row`));
        }
        expect(app.shows(`id:${state.id}-new-list`)).toBe(mobilePinToSheetParts(state).includes("new-list"));
        expect(app.shows(`id:${state.id}-unpin`)).toBe(Boolean(state.current));
      });
    }
  }

  test("the dialog and every action have an accessible name", async () => {
    const app = await openState(mobilePinToSheetState(base));
    expect(app.accessibility("role:dialog")?.name).toBe("Pin to");
    for (const [id, label] of [
      ["panel-close", "Close"],
      [`${base}-pinned`, "Pinned"],
      [`${base}-list-release`, "Release"],
      [`${base}-list-triage`, "Triage"],
      [`${base}-new-list`, "New list…"],
      [`${base}-unpin`, "Unpin session"],
    ]) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: label, disabled: false });
    }
  });

  test("the narrow frame keeps the full accessible name, and RTL translates the controls", async () => {
    const narrow = mobilePinToSheetState(`${unit}-narrow`);
    const narrowApp = await openState(narrow);
    expect(narrowApp.layout("id:panel-sheet")?.width).toBe(narrow.width);
    expect(narrowApp.accessibility(`id:${narrow.id}-list-release`)?.name).toBe(narrow.pinLists[0].name);
    const rtl = mobilePinToSheetState(`${unit}-rtl`);
    const rtlApp = await openState(rtl);
    expect(rtlApp.accessibility("id:panel-close")?.name).toBe("إغلاق");
    expect(rtlApp.accessibility(`id:${rtl.id}-pinned`)?.name).toBe("المثبّتة");
    expect(rtlApp.accessibility(`id:${rtl.id}-list-release`)?.name).toBe(rtl.pinLists[0].name);
  });

  test("after selecting a destination, reopening marks that destination as current", async () => {
    const state = mobilePinToSheetState(base);
    const app = await openState(state);
    const pinned = `id:${base}-pinned`;
    const triageRow = `id:${base}-list-triage-row`;
    const selectedFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${base}-list-triage-row`)?.background;
    expectReactBox({ id: triageRow, fill: app.viewStyle(triageRow)?.backgroundColor ?? null }, { id: triageRow, fill: selectedFill });
    await app.press(pinned);
    expect(probeCount(app, "pin:default")).toBe(1);
    await app.press(`id:${base}-open`);
    await app.waitFor(pinned);
    await app.wait(enterTime);
    expectReactBox({ id: `${base}-pinned-row`, fill: app.viewStyle(`${pinned}-row`)?.backgroundColor ?? null }, {
      id: `${base}-pinned-row`, fill: selectedFill,
    });
    expect(app.viewStyle(triageRow)?.backgroundColor ?? null).toBe(null);
  });

  for (const suffix of ["sections-full", "lists-full"]) {
    test(`the new-list action is unavailable when ${suffix}`, async () => {
      const state = mobilePinToSheetState(`${unit}-${suffix}`);
      const app = await openState(state);
      await expect(app.press(`id:${state.id}-new-list`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, "request-new-list")).toBe(0);
      expect(probeCount(app, "close")).toBe(0);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const state = mobilePinToSheetState(from);
      const app = await openState(state);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          if (step.waitFor === `${from}-pinned` && !state.open) await app.wait(enterTime);
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      const suffix = id.slice(unit.length + 1);
      const expected = Object.entries(expectedCalls).find(([name]) => name === suffix)?.[1];
      if (!expected) throw new Error(`Missing expected calls for ${id}`);
      for (const call of probes) {
        expect({ call, count: probeCount(app, call) }).toEqual({ call, count: expected.some((name) => name === call) ? 1 : 0 });
      }
      const remainsOpen = ["opened", "space-opened", "close-hover", "reopen-selected"].includes(suffix);
      expect(app.shows("id:panel-sheet")).toBe(remainsOpen);
    });
  }
});
