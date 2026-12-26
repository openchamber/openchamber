import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { commitDrillHeaderStates } from "../../src/ui/commit-drill-header.states";
import interactions from "../../units/commit-drill-header/interactions.json";
import reactDark from "../../units/commit-drill-header/react.dark.layout.json";
import reactLight from "../../units/commit-drill-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "commit-drill-header";
const base = `${unit}-base`;
const hashOnly = `${unit}-hash-only`;
const focused = `${unit}-focused`;
const busy = `${unit}-busy`;
const readOnly = `${unit}-readonly`;
const resetOnly = `${unit}-reset-only`;
const copyLabel = "Copier SHA";
const backLabel = "Retour aux commits";
const moreLabel = "Plus d’actions";
const mutationItems = [
  ["checkout", "Basculer"],
  ["create-branch", "Créer une branche ici"],
  ["cherry-pick", "Cherry-pick"],
  ["revert", "Revenir"],
] as const;
const resetItems = [
  ["reset-soft", "Soft — conserver l'index"],
  ["reset-mixed", "Mixte\u00a0–\u00a0modifications hors index"],
  ["reset-hard", "Hard — annuler toutes les modifications"],
] as const;

const selector = (id: string) => `id:${id
  .replace("-actions-trigger", "-actions")
  .replace("-actions-menu-sub-", "-actions-")
  .replace("-actions-menu-copy-sha", "-actions-copy")
  .replace("-actions-menu-", "-actions-")
  .replace("-create-branch", "-openCreateBranch")
  .replace("-cherry-pick", "-cherryPick")}`;
const menu = (frame: string) => `${frame}-actions-menu`;
const state = (id: string) => {
  const found = commitDrillHeaderStates.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown fixture frame: ${id}`);
  return found.props;
};

// The fixture draws only once its language has loaded, after openUnit has measured it, and frames below the viewport
// are left out. Open tall enough for every frame and wait for the last one.
const VIEWPORT_HEIGHT = 2000;

async function openHeader(colorScheme?: OpenOptions["colorScheme"]) {
  const app = await openUnit(unit, { colorScheme, height: VIEWPORT_HEIGHT });
  for (const { id } of commitDrillHeaderStates) await app.waitFor(selector(`${id}-copy`));
  return app;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  await app.waitFor(selector(`${interaction.from}-frame`));
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
    if ("key" in step && step.key) await app.keyboard.press(step.key.replace(/^Arrow/, "").toLowerCase());
  }
}

function expectAction(app: App, frame: string, action: string, count = 1) {
  expect(probeCount(app, `${frame}:${action}:${JSON.stringify(state(frame).commit)}`)).toBe(count);
}

describe("CommitDrillHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every header and copy button has the React height and fill, ${scheme}`, async () => {
      const app = await openHeader(scheme);
      const ids = commitDrillHeaderStates.flatMap(({ id }) => [id, `${id}-frame`, `${id}-copy`, `${id}-copy-icon`]);
      for (const id of ids) {
        expect(react.nodes.filter((node: { testID: string }) => node.testID === id)).toHaveLength(1);
      }
      expectHeightsAndFills(app, react, ids);
    });

    test(`copy hover changes its text to React's hover color, ${scheme}`, async () => {
      const app = await openHeader(scheme);
      const id = `${base}-copy`;
      const sha = state(base).hash.slice(0, 8);
      const text = `${selector(id)} >> text:${sha}`;
      const expected = react.nodes.find((node: { testID: string }) => node.testID === id);
      expect(expected?.states.hover.color).toBeDefined();
      expect(app.spanStyle(text).color).toBe(expected.color);
      await play(app, "copy-hovered");
      expect(app.spanStyle(text).color).toBe(expected.states.hover.color);
    });
  }

  test("draws the heading, author and shortened SHA, with a SHA-only fallback when details are missing", async () => {
    const app = await openHeader();
    const text = app.texts();
    for (const { id, props } of commitDrillHeaderStates) {
      if (props.commit?.message) expect(text).toContain(props.commit.message);
      // In the narrow header the author is left with no width in React too.
      if (props.commit?.author_name && id !== "commit-drill-header-narrow") expect(text).toContain(props.commit.author_name);
      expect(text).toContain(props.hash.slice(0, 8));
    }
    expect(text).toContain("·");
    for (const node of reactLight.nodes) if (node.text && node.bounds.width > 0) expectReactText(text, node.text);
    expect(app.count(selector(`${hashOnly}-author`))).toBe(0);
    expect(app.count(selector(`${hashOnly}-separator`))).toBe(0);
    expect(app.count(selector(`${hashOnly}-actions-trigger`))).toBe(0);
  });

  test("the back, SHA and more controls have React's roles and names in every frame", async () => {
    const app = await openHeader();
    for (const { id, props } of commitDrillHeaderStates) {
      expect(app.accessibility(selector(`${id}-back`))).toMatchObject({ role: "button", name: backLabel, disabled: false });
      expect(app.accessibility(selector(`${id}-copy`))).toMatchObject({
        role: "button", name: props.hash.slice(0, 8), description: copyLabel, disabled: false,
      });
      if (props.commit) {
        expect(app.accessibility(selector(`${id}-actions-trigger`))).toMatchObject({ role: "button", name: moreLabel, disabled: false });
      }
    }
  });

  test("back and copy each call their handler once, with the full hash available even without details", async () => {
    const app = await openHeader();
    await play(app, "back-pressed");
    await play(app, "copy-pressed");
    expect(probeCount(app, `${base}:back`)).toBe(1);
    expect(probeCount(app, `${hashOnly}:copy:${state(hashOnly).hash}`)).toBe(1);
    expect(probeCount(app, `${hashOnly}:copy:${state(hashOnly).hash.slice(0, 8)}`)).toBe(0);
    expectAction(app, base, "copy-sha", 0);
  });

  for (const [interaction, label] of [["back-tooltip", backLabel], ["actions-tooltip", moreLabel]] as const) {
    test(`hover reveals the ${interaction} label`, async () => {
      const app = await openHeader();
      await play(app, interaction);
      expect(app.texts()).toContain(label);
    });
  }

  test("requested focus lands on Back, and Enter activates it once", async () => {
    const app = await openHeader();
    await app.waitUntil(() => probeCount(app, `${focused}:focused`) === 1);
    await play(app, "back-enter");
    expect(probeCount(app, `${focused}:back`)).toBe(1);
    expect(probeCount(app, `${base}:focused`)).toBe(0);
  });

  test("Tab from Back reaches SHA and Space copies the full hash once", async () => {
    const app = await openHeader();
    await app.waitUntil(() => probeCount(app, `${focused}:focused`) === 1);
    await play(app, "copy-space");
    expect(probeCount(app, `${focused}:copy:${state(focused).hash}`)).toBe(1);
    expect(probeCount(app, `${focused}:back`)).toBe(0);
  });

  test("ArrowDown opens More, Escape restores the trigger without running an action", async () => {
    const app = await openHeader();
    await app.waitUntil(() => probeCount(app, `${focused}:focused`) === 1);
    await play(app, "menu-closed-with-escape");
    const copyItem = selector(`${menu(focused)}-copy-sha`);
    await app.waitFor(copyItem, { state: "gone" });
    expectAction(app, focused, "copy-sha", 0);
    await app.keyboard.press("enter");
    await app.waitFor(copyItem);
  });

  test("opening More by keyboard and choosing Copy SHA calls the menu controller", async () => {
    const app = await openHeader();
    await app.waitUntil(() => probeCount(app, `${focused}:focused`) === 1);
    await play(app, "menu-copy-with-keyboard");
    expectAction(app, focused, "copy-sha");
    expect(probeCount(app, `${focused}:copy:${state(focused).hash}`)).toBe(0);
  });

  test("ArrowDown moves the menu highlight from Copy SHA to Checkout", async () => {
    const app = await openHeader();
    await app.waitUntil(() => probeCount(app, `${focused}:focused`) === 1);
    await play(app, "menu-highlight-checkout");
    await app.keyboard.press("enter");
    expectAction(app, focused, "checkout");
    expectAction(app, focused, "copy-sha", 0);
  });

  test("More shows named menu items that each forward the selected commit once", async () => {
    const app = await openHeader();
    for (const [part, label] of [["copy-sha", copyLabel], ...mutationItems] as const) {
      await play(app, "menu-open");
      const item = selector(`${menu(base)}-${part}`);
      expect(app.accessibility(item)).toMatchObject({ role: "menuitem", name: label, disabled: false });
      await app.press(item);
      expectAction(app, base, part);
      await app.waitFor(item, { state: "gone" });
    }
    expect(probeCount(app, `${base}:back`)).toBe(0);
  });

  test("read-only exposes Copy SHA alone, and busy refuses every mutation", async () => {
    const app = await openHeader();
    await play(app, "menu-readonly");
    for (const [part] of [...mutationItems, ["reset"]] as const) {
      expect(app.count(selector(`${menu(readOnly)}-${part}`))).toBe(0);
    }
    await app.press(selector(`${menu(readOnly)}-copy-sha`));
    expectAction(app, readOnly, "copy-sha");
    await app.waitFor(selector(`${menu(readOnly)}-copy-sha`), { state: "gone" });
    await play(app, "menu-busy");
    for (const [part, label] of [...mutationItems, ["reset", "Réinitialiser..."]] as const) {
      const item = selector(`${menu(busy)}-${part}`);
      expect(app.accessibility(item)).toMatchObject({ role: "menuitem", name: label, disabled: true });
      await expect(app.press(item)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expectAction(app, busy, part, 0);
    }
    await app.press(selector(`${menu(busy)}-copy-sha`));
    expectAction(app, busy, "copy-sha");
  });

  test("the reset submenu passes the correct mode and commit for every choice", async () => {
    const app = await openHeader();
    for (const [part, label] of resetItems) {
      await play(app, "reset-open");
      expect(app.accessibility(selector(`${menu(resetOnly)}-reset`))).toMatchObject({ role: "menuitem", name: "Réinitialiser..." });
      const item = selector(`${menu(resetOnly)}-sub-${part}`);
      expect(app.accessibility(item)).toMatchObject({ role: "menuitem", name: label, disabled: false });
      await app.press(item);
      expectAction(app, resetOnly, part);
      await app.waitFor(item, { state: "gone" });
    }
  });
});
