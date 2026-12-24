import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { handToLeadLeads, handToLeadMenuStates } from "../../src/ui/hand-to-lead-menu.states";
import reactDark from "../../units/hand-to-lead-menu/react.dark.layout.json";
import reactLight from "../../units/hand-to-lead-menu/react.light.layout.json";
import { withoutFocusLayer } from "../helpers/focus-layer";
import { openUnit, probeCount } from "../helpers/open-unit";

const reference = { light: reactLight, dark: reactDark };
const OPEN = "hand-to-lead-menu-open";
const CLOSED = "hand-to-lead-menu-closed";
const RTL = "hand-to-lead-menu-rtl";
const BEHAVIOR = "hand-to-lead-menu-behavior";

type ReferenceNode = (typeof reactLight)["nodes"][number];

const id = (value: string) => `id:${value}`;
const fill = (app: App, testID: string) => app.viewStyle(id(testID))?.backgroundColor ?? null;
const hoverFill = (testID: string) => {
  const node: ReferenceNode | undefined = reference.light.nodes.find((entry: ReferenceNode) => entry.testID === testID);
  return node?.states?.hover?.background;
};

async function lit(app: App, testID: string, color: string | null | undefined) {
  await app.waitUntil(() => matchesReactColor(fill(app, testID), color), { timeout: 1000 });
  return fill(app, testID);
}

async function openBehavior(params: Record<string, string> = {}) {
  const app = await openUnit("hand-to-lead-menu-behavior", {}, params);
  await app.waitUntil(() => app.shows(id(BEHAVIOR)));
  return app;
}

async function openBehaviorLeads(params: Record<string, string> = {}) {
  const app = await openBehavior(params);
  await app.press(id(BEHAVIOR));
  await app.waitUntil(() => app.shows(id(`${BEHAVIOR}-lead-ses-lead-1`)));
  return app;
}

describe("HandToLeadMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("hand-to-lead-menu", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(id(OPEN)));
      await app.hover(id(RTL));
      for (const node of withoutFocusLayer(react, [RTL]).nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        expectReactBox({ id: node.testID, height: app.layout(id(node.testID))?.height, fill: fill(app, node.testID) }, {
          id: node.testID,
          height: node.bounds.height,
          fill: node.background,
        });
      }
      for (const state of handToLeadMenuStates) {
        if (state.variant === "no-leads" || state.variant === "no-project") {
          expect({ id: state.id, shown: app.count(id(state.id)) }).toEqual({ id: state.id, shown: 0 });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("hand-to-lead-menu");
    await app.waitUntil(() => app.shows(id(OPEN)));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the submenu lists the project's leads, an untitled one by the untitled label", async () => {
    const app = await openBehaviorLeads();
    expect(app.texts()).toContain("Release lead");
    expect(app.texts()).toContain(t("sessions.sidebar.session.untitled"));
    expect(app.texts()).toContain(handToLeadLeads[2].title);
    expect(app.accessibility(id(`${BEHAVIOR}-lead-ses-lead-1`))).toMatchObject({ role: "menuitem", name: "Release lead" });
    expect(app.accessibility(id(`${BEHAVIOR}-lead-ses-lead-2`))?.name).toBe(t("sessions.sidebar.session.untitled"));
    expect(app.accessibility(id(`${BEHAVIOR}-lead-ses-lead-3`))?.name).toBe(handToLeadLeads[2].title);
  });

  test("the submenu's row carries React's label, and hovering it shows its hint", async () => {
    const app = await openBehavior();
    expect(app.texts()).toContain(t("sessions.sidebar.session.menu.handToLead"));
    // One menu item, as React's: the hint sits on the trigger, not around it as a second item.
    expect(app.count(`role:menuitem[${t("sessions.sidebar.session.menu.handToLead")}]`)).toBe(1);
    await app.hover(id(BEHAVIOR));
    await app.waitUntil(() => app.texts().includes(t("sessions.sidebar.session.menuHint.handToLead")));
    await app.waitUntil(() => app.shows(id(`${BEHAVIOR}-lead-ses-lead-1`)));
  });

  test("without a project or without leads there is no submenu", async () => {
    const app = await openUnit("hand-to-lead-menu");
    await app.waitUntil(() => app.shows(id(OPEN)));
    expect(app.count(id("hand-to-lead-menu-no-leads"))).toBe(0);
    expect(app.count(id("hand-to-lead-menu-no-project"))).toBe(0);
  });

  test("choosing a lead hands the session to it once and closes the menu", async () => {
    const app = await openBehaviorLeads();
    await app.press(id(`${BEHAVIOR}-lead-ses-lead-2`));
    expect(probeCount(app, "hand:ses-worker:ses-lead-2")).toBe(1);
    await app.waitUntil(() => app.count(id(BEHAVIOR)) === 0, { timeout: 1000 });
  });

  test("a failed hand-off shows an error toast", async () => {
    const app = await openBehaviorLeads({ hand: "fail" });
    await app.press(id(`${BEHAVIOR}-lead-ses-lead-1`));
    expect(probeCount(app, "hand:ses-worker:ses-lead-1")).toBe(1);
    await app.waitUntil(() => app.texts().includes(t("sessions.sidebar.session.handToLead.failed")));
    expect(app.texts()).toContain("The lead is busy");
  });

  test("the appearance item opens the lead appearance once", async () => {
    const app = await openBehavior();
    await app.waitUntil(() => app.shows(id(`${BEHAVIOR}-appearance`)));
    expect(app.accessibility(id(`${BEHAVIOR}-appearance`))).toMatchObject({
      role: "menuitem",
      name: t("sessions.sidebar.session.menu.leadAppearance"),
    });
    await app.press(id(`${BEHAVIOR}-appearance`));
    expect(probeCount(app, "appearance:ses-lead-1")).toBe(1);
  });

  test("Ctrl+N, Right, Down and Up move the keyboard highlight, and Escape closes the submenu, then the menu", async () => {
    const app = await openBehavior();
    const on = hoverFill(CLOSED);
    await app.keyboard.press("ctrl+n");
    expectReactBox({ id: BEHAVIOR, hover: await lit(app, BEHAVIOR, on) }, { id: BEHAVIOR, hover: on });
    await app.keyboard.press("right");
    expectReactBox({ id: `${BEHAVIOR}-lead-ses-lead-1`, hover: await lit(app, `${BEHAVIOR}-lead-ses-lead-1`, hoverFill(`${OPEN}-lead-ses-lead-1`)) }, { id: `${BEHAVIOR}-lead-ses-lead-1`, hover: hoverFill(`${OPEN}-lead-ses-lead-1`) });
    await app.keyboard.press("down");
    expectReactBox({ id: `${BEHAVIOR}-lead-ses-lead-2`, hover: await lit(app, `${BEHAVIOR}-lead-ses-lead-2`, hoverFill(`${OPEN}-lead-ses-lead-2`)) }, { id: `${BEHAVIOR}-lead-ses-lead-2`, hover: hoverFill(`${OPEN}-lead-ses-lead-2`) });
    await app.keyboard.press("up");
    expectReactBox({ id: `${BEHAVIOR}-lead-ses-lead-1`, hover: await lit(app, `${BEHAVIOR}-lead-ses-lead-1`, hoverFill(`${OPEN}-lead-ses-lead-1`)) }, { id: `${BEHAVIOR}-lead-ses-lead-1`, hover: hoverFill(`${OPEN}-lead-ses-lead-1`) });
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(id(`${BEHAVIOR}-lead-ses-lead-1`)) === 0, { timeout: 1000 });
    expect(app.shows(id(BEHAVIOR))).toBe(true);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(id(BEHAVIOR)) === 0, { timeout: 1000 });
  });

  test("no item is disabled", async () => {
    const app = await openBehaviorLeads();
    expect(app.accessibility(id(`${BEHAVIOR}-lead-ses-lead-1`))?.disabled).not.toBe(true);
    expect(app.accessibility(id(`${BEHAVIOR}-appearance`))?.disabled).not.toBe(true);
  });
});
