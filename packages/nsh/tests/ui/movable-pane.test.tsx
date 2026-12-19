import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { movablePaneStates, paneHeight } from "../../src/ui/movable-pane.states";
import interactions from "../../units/movable-pane/interactions.json";
import reactDark from "../../units/movable-pane/react.dark.layout.json";
import reactLight from "../../units/movable-pane/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const pane = "id:movable-pane-base";
const draft = `${pane}-draft`;
const close = "id:movable-pane-close";
const toggleHost = "id:movable-pane-toggle-host";
type Step = (typeof interactions)[number]["steps"][number];

async function play(app: App, id: string, afterStep?: (index: number) => void) {
  const interaction = interactions.find((entry) => entry.id === id);
  if (!interaction) throw new Error(`Missing interaction: ${id}`);
  const take = async (step: Step) => {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  };
  for (const [index, step] of interaction.steps.entries()) {
    await take(step);
    afterStep?.(index);
  }
}

function panePosition(app: App) {
  const layout = app.layout(pane);
  const frame = app.layout(`${pane}-frame`);
  if (!layout || !frame) return null;
  return { x: layout.x - frame.x, y: layout.y - frame.y, width: layout.width };
}

describe("MovablePane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("movable-pane", { colorScheme: scheme });
      for (const state of movablePaneStates) {
        const frameID = `${state.id}-frame`;
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === frameID)).toBe(true);
        expect(app.count(`id:${frameID}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === state.id);
        if (state.content === "empty") {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${state.id}`)).toBe(0);
          continue;
        }
        const { id } = state;
        if (!expected) throw new Error(`React did not draw ${id}`);
        const layout = app.layout(`id:${id}`);
        const root = app.layout("id:fixture");
        expectReactBox({
          id,
          x: layout && root && layout.x - root.x,
          y: layout && root && layout.y - root.y,
          width: layout?.width,
          height: layout?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, {
          id, x: expected.bounds.x, y: expected.bounds.y, width: expected.bounds.width, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("movable-pane");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text) expect(texts).toContain(node.text);
    }
  });

  test("moves the same draft right to left to bottom and keeps keyboard focus and the edit", async () => {
    const app = await openUnit("movable-pane");
    expect(panePosition(app)).toEqual({ x: 224, y: 0, width: 224 });
    await play(app, "movable-pane-draft-moved", (index) => {
      if (index === 1) expect(panePosition(app)).toEqual({ x: 0, y: 0, width: 224 });
    });
    expect(panePosition(app)).toEqual({ x: 0, y: paneHeight, width: 448 });
    expect(app.value(draft)).toBe("unsaved");
    expect(probeCount(app, "draft:move")).toBe(2);
    expect(probeCount(app, "draft:mount")).toBe(1);
    expect(probeCount(app, "draft:unmount")).toBe(0);
  });

  test("keeps the draft out of sight and the accessibility tree until its destination arrives", async () => {
    const app = await openUnit("movable-pane");
    await play(app, "movable-pane-host-arrived", (index) => {
      if (index !== 2) return;
      expect(app.shows(pane)).toBe(false);
      expect(app.accessibility(draft)).toBeNull();
    });
    expect(panePosition(app)).toEqual({ x: 0, y: 0, width: 224 });
    expect(app.value(draft)).toBe("unsaved");
    expect(probeCount(app, "host:detach")).toBe(1);
    expect(probeCount(app, "host:attach")).toBe(1);
    expect(probeCount(app, "draft:move")).toBe(1);
    expect(probeCount(app, "draft:mount")).toBe(1);
    expect(probeCount(app, "draft:unmount")).toBe(0);
  });

  test("a pane first mounted without its destination appears when the host registers", async () => {
    const app = await openUnit("movable-pane", {}, { state: "movable-pane-initially-missing" });
    expect(app.shows(pane)).toBe(false);
    expect(app.accessibility(draft)).toBeNull();
    await play(app, "movable-pane-initial-host-arrived");
    expect(panePosition(app)).toEqual({ x: 0, y: 0, width: 224 });
    expect(app.value(draft)).toBe("initial edit");
    expect(probeCount(app, "host:attach")).toBe(1);
    expect(probeCount(app, "draft:mount")).toBe(1);
    expect(probeCount(app, "draft:unmount")).toBe(0);
  });

  test("names the fixture controls and removes the draft when the pane unmounts", async () => {
    const app = await openUnit("movable-pane");
    expect(app.accessibility(draft)).toMatchObject({ role: "textbox", name: "Chat" });
    expect(app.accessibility(toggleHost)).toMatchObject({ role: "button", name: "Collapse panel" });
    expect(app.accessibility(close)).toMatchObject({ role: "button", name: "Close panel" });
    await play(app, "movable-pane-closed");
    expect(app.shows(pane)).toBe(false);
    expect(app.accessibility(draft)).toBeNull();
    expect(app.accessibility(close)?.disabled).toBe(true);
    await expect(app.press(close)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "pane:close")).toBe(1);
    expect(probeCount(app, "draft:unmount")).toBe(1);
  });
});
