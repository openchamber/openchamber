import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { guestApprovalDialogState, guestApprovalDialogStates } from "../../src/ui/guest-approval-dialog.states";
import interactions from "../../units/guest-approval-dialog/interactions.json";
import reactDark from "../../units/guest-approval-dialog/react.dark.layout.json";
import reactLight from "../../units/guest-approval-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "guest-approval-dialog";
const BASE = `${UNIT}-base`;
const BUSY = `${UNIT}-busy`;
const id = (value: string) => `id:${value}`;

async function openState(stateId: string, colorScheme: "light" | "dark" = "light") {
  const state = guestApprovalDialogState(stateId);
  const app = await openUnit(UNIT, { width: state.width, height: state.height, colorScheme }, { state: state.id });
  await app.waitFor(id(state.closed ? `${state.id}-trigger` : `${state.id}-title`));
  return app;
}

type Reference = {
  nodes: { testID: string; bounds: { height: number }; background: string | null; text: string | null }[];
};

function checkLayout(app: App, react: Reference) {
  for (const expected of react.nodes) {
    const selector = id(expected.testID);
    expectReactBox({
      id: expected.testID,
      height: app.layout(selector)?.height,
      fill: app.viewStyle(selector)?.backgroundColor ?? null,
    }, {
      id: expected.testID,
      height: expected.bounds.height,
      fill: expected.background,
    });
    if (expected.text && !expected.testID.endsWith("-close")) {
      expect(app.texts()).toContain(expected.text);
    }
  }
}

const recordedOutcome = new Map([
  [`${UNIT}-approved`, "approve:teapot-tools"],
  [`${UNIT}-declined`, "decline:teapot-tools"],
  [`${UNIT}-deferred`, "later"],
  [`${UNIT}-closed-by-button`, "dismiss"],
  [`${UNIT}-closed-by-escape`, "dismiss"],
  [`${UNIT}-declined-by-keyboard`, "decline:teapot-tools"],
]);
const outcomes = ["approve:teapot-tools", "decline:teapot-tools", "later", "dismiss"];

describe("GuestApprovalDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React reference heights, fills and text in ${scheme}`, async () => {
      const reference: Reference = react;
      for (const { id: stateId } of guestApprovalDialogStates) {
        const nodes = reference.nodes.filter(({ testID }) => testID === stateId || testID.startsWith(`${stateId}-`));
        if (!nodes.length) continue;
        const app = await openState(stateId, scheme);
        checkLayout(app, { nodes });
      }
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(id(step.press));
        if ("hover" in step) {
          const selector = id(step.hover);
          const rest = app.viewStyle(selector)?.backgroundColor;
          await app.hover(selector);
          expect(app.viewStyle(selector)?.backgroundColor).not.toBe(rest);
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
      }
      const outcome = recordedOutcome.get(interaction.id);
      if (outcome) await app.waitUntil(() => !app.shows(id(interaction.from)));
      expect(app.shows(id(interaction.from))).toBe(outcome === undefined);
      for (const name of outcomes) expect(probeCount(app, `${interaction.from}:${name}`)).toBe(name === outcome ? 1 : 0);
      expect(probeCount(app, `${interaction.from}:open`)).toBe(interaction.from === `${UNIT}-closed` ? 1 : 0);
    });
  }

  test("names and describes the modal, and names every button", async () => {
    const app = await openState(BASE);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Allow Teapot Tools?");
    expect(dialog?.description).toBe("Teapot Tools v1.0.0 wants to:");
    for (const [control, name] of [["decline", "Remove"], ["later", "Not now"], ["approve", "Allow and enable"], ["close", "Close"]]) {
      const node = app.accessibility(id(`${BASE}-${control}`));
      expect({ role: node?.role, name: node?.name }).toEqual({ role: "button", name });
    }
    const closed = await openState(`${UNIT}-closed`);
    const trigger = closed.accessibility(id(`${UNIT}-closed-trigger`));
    expect({ role: trigger?.role, name: trigger?.name }).toEqual({ role: "button", name: "Review permissions" });
    expect(closed.shows(id(`${UNIT}-closed`))).toBe(false);
  });

  test("a pending decision blocks the footer and ignores backdrop dismissal", async () => {
    const app = await openState(BUSY);
    for (const control of ["decline", "later", "approve"]) {
      const selector = id(`${BUSY}-${control}`);
      expect(app.enabled(selector)).toBe(false);
      expect(app.accessibility(selector)?.disabled).toBe(true);
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await app.press(id(`${BUSY}-backdrop`), { position: { x: 8, y: 8 } });
    expect(app.shows(id(BUSY))).toBe(true);
    for (const name of outcomes) expect(probeCount(app, `${BUSY}:${name}`)).toBe(0);
  });

  test("a backdrop press dismisses once when idle", async () => {
    const app = await openState(BASE);
    await app.press(id(`${BASE}-backdrop`), { position: { x: 8, y: 8 } });
    await app.waitFor(id(`${BASE}-trigger`));
    expect(probeCount(app, `${BASE}:dismiss`)).toBe(1);
  });

  test("reviewing an OpenCode plugin from the closed state explains where it runs", async () => {
    const closed = `${UNIT}-closed`;
    const app = await openState(closed);
    await app.press(id(`${closed}-trigger`));
    expect(app.texts()).toContain("Allow Teapot Tools?");
    expect(app.texts()).toContain("Add a plugin to OpenCode");
    expect(app.texts()).toContain("Loads this package's plugin into your OpenCode while the extension is on. Plugin code runs inside OpenCode with your full access, like the extension's service.");
  });

  test("sidebar marks are their own permission and say what a click opens", async () => {
    for (const destination of ["link", "panel"]) {
      const app = await openState(`${UNIT}-marks-${destination}`);
      const texts = app.texts();
      const panel = "A click opens its panel.";
      const link = "A click opens the link it gives.";
      expect(texts).toContain("Show marks in the sidebar");
      expect(texts).toContain("Small icons with a tooltip on the sessions and worktrees it names.");
      expect(texts).toContain(destination === "panel" ? panel : link);
      expect(texts).not.toContain(destination === "panel" ? link : panel);
      expect(app.shows(id(`${UNIT}-marks-${destination}-later`))).toBe(false);
    }
  });

  for (const name of ["narrow", "rtl", "service"] as const) {
    test(`shows the permission details in the ${name} state`, async () => {
      const state = `${UNIT}-${name}`;
      const app = await openState(state);
      const item = {
        narrow: "filesystem-listed-item-1",
        rtl: "links-links-item-1",
        service: "service-schedule-item-1",
      }[name];
      expect(app.count(id(`${state}-capability-${item}`))).toBe(1);
      if (name === "narrow") {
        expect(app.layout(id(state))?.width).toBe(390);
        expect(app.texts().some((text) => text.includes("Nightly Build Reports and Deployment History") && !text.startsWith("Allow"))).toBe(true);
      }
      if (name === "rtl") {
        const close = app.layout(id(`${state}-close`));
        const popup = app.layout(id(state));
        expect((close?.x ?? 0) - (popup?.x ?? 0)).toBe(10);
        expect(app.accessibility(id(`${state}-later`))?.name).toBe("ليس الآن");
      }
    });
  }
});
