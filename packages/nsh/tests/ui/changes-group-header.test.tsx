import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { changesGroupHeaderStates } from "../../src/ui/changes-group-header.states";
import interactions from "../../units/changes-group-header/interactions.json";
import reactDark from "../../units/changes-group-header/react.dark.layout.json";
import reactLight from "../../units/changes-group-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "changes-group-header";
const base = `${unit}-base`;
const tooltip = `id:${base}-tooltip`;

async function play(app: App, interaction: string) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${interaction}`);
  if (!scenario) throw new Error(`Missing interaction: ${interaction}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("ChangesGroupHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of changesGroupHeaderStates) {
        for (const part of [id, `${id}-frame`, `${id}-action`, `${id}-toggle`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expect(expected).toBeDefined();
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names both buttons and exposes whether each group is expanded", async () => {
    const app = await openUnit(unit);
    for (const { id, labels, props } of changesGroupHeaderStates) {
      const staged = props.actionSymbol === "-";
      const title = labels?.title ?? (staged ? "Staged" : "Changes");
      const action = labels?.actionAllLabel ?? (staged ? "Unstage all changes" : "Stage all changes");
      expect(app.accessibility(`id:${id}-action`)).toMatchObject({ role: "button", name: action, disabled: false });
      expect(app.accessibility(`id:${id}-toggle`)).toMatchObject({
        role: "button", name: `${title} ${props.count}`, expanded: !props.collapsed, disabled: false,
      });
    }
  });

  test("a tree header follows the viewport width when its content is wider", async () => {
    const app = await openUnit(unit);
    const header = `id:${unit}-tree-later`;
    expect(app.layout(header)?.width).toBe(app.layout(`${header}-frame`)?.width);
  });

  test("calls each press handler once without activating its sibling", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of changesGroupHeaderStates) {
      await app.press(`id:${id}-action`);
      expect(probeCount(app, `${id}:onActionAll`)).toBe(1);
      expect(probeCount(app, `${id}:onToggleCollapsed`)).toBe(0);
      expect(app.accessibility(`id:${id}-toggle`)?.expanded).toBe(!props.collapsed);

      if (id === base) await play(app, "toggle-press");
      else await app.press(`id:${id}-toggle`);
      expect(probeCount(app, `${id}:onToggleCollapsed`)).toBe(1);
      expect(probeCount(app, `${id}:onActionAll`)).toBe(1);
      expect(app.accessibility(`id:${id}-toggle`)?.expanded).toBe(props.collapsed);
    }
  });

  test("Tab reaches the action and then the disclosure, with Enter and Space activating them", async () => {
    const app = await openUnit(unit);
    await play(app, "keyboard");
    expect(probeCount(app, `${base}:onActionAll`)).toBe(1);
    expect(probeCount(app, `${base}:onToggleCollapsed`)).toBe(1);
    expect(app.accessibility(`id:${base}-toggle`)?.expanded).toBe(false);
  });

  test("hover shows the action tooltip without activating the action", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    expect(app.shows(tooltip)).toBe(false);
    await play(app, "hover");
    expect(app.texts()).toContain("Stage all changes");
    expect(probeCount(app, `${base}:onActionAll`)).toBe(0);
  });

  test("keyboard focus opens the action tooltip and moving to the disclosure closes it", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, "keyboard-tooltip");
    expect(app.texts()).toContain("Stage all changes");
    await app.keyboard.press("tab");
    await app.waitFor(tooltip, { state: "gone" });
    expect(probeCount(app, `${base}:onActionAll`)).toBe(0);
  });

  for (const [interaction, calls] of [["tooltip-dismissed", 0], ["action-press", 1]] as const) {
    test(`${interaction} closes the tooltip and records ${calls} action presses`, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await play(app, interaction);
      await app.waitFor(tooltip, { state: "gone" });
      expect(probeCount(app, `${base}:onActionAll`)).toBe(calls);
      expect(probeCount(app, `${base}:onToggleCollapsed`)).toBe(0);
    });
  }
});
