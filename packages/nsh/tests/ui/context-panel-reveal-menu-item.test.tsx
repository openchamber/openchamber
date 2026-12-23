import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { contextPanelRevealMenuItemStates as states, revealMenuFixture } from "../../src/ui/context-panel-reveal-menu-item.states";
import interactions from "../../units/context-panel-reveal-menu-item/interactions.json";
import reactDark from "../../units/context-panel-reveal-menu-item/react.dark.layout.json";
import reactLight from "../../units/context-panel-reveal-menu-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "context-panel-reveal-menu-item";
const item = (part: string) => `id:${unit}-${part}`;
const label = "In Dateimanager öffnen";
const error = "Pfad konnte nicht angezeigt werden";

function revealCount(app: App, part: string) {
  const state = states.find(({ id }) => id === `${unit}-${part}`);
  if (!state) throw new Error(`No reveal state ${part}`);
  return probeCount(app, `reveal:${state.id}:${state.props.filePath}`);
}

async function openMenu(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(item("base"));
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${scenario}`);
  if (!interaction) throw new Error(`No reveal interaction ${scenario}`);
  for (const step of interaction.steps) {
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("press" in step && step.press) {
      if (step.press === revealMenuFixture.trigger || step.press.startsWith("reveal-platform-")) await app.waitFor(item("base"), { state: "gone" });
      await app.press(`id:${step.press}`);
    }
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
  }
}

describe("ContextPanelRevealMenuItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openMenu(scheme);
      for (const { id, availability } of states) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        const shown = !["missing", "browser", "foreign", "space"].includes(availability);
        expect({ id, reference: !!expected }).toEqual({ id, reference: shown });
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    test(`pointer and keyboard take React's highlight fill, ${scheme}`, async () => {
      const referenceHover = (part: string) =>
        react.nodes.find((node: ReferenceNode) => node.testID === `${unit}-${part}`)?.states?.hover?.background;
      const hovered = await openMenu(scheme);
      await play(hovered, "hovered");
      expectReactBox({ id: "base", hover: hovered.viewStyle(item("base"))?.backgroundColor ?? null }, { id: "base", hover: referenceHover("base") });
      const highlighted = await openMenu(scheme);
      await play(highlighted, "keyboard-highlighted");
      expectReactBox({ id: "narrow", hover: highlighted.viewStyle(item("narrow"))?.backgroundColor ?? null }, { id: "narrow", hover: referenceHover("narrow") });
      expect(revealCount(highlighted, "narrow")).toBe(0);
    });
  }

  test("shows React's texts and names every available option", async () => {
    const app = await openMenu();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(app.accessibility(item("trigger"))?.role).toBe("button");
    expect(app.accessibility(item("trigger"))?.label).toBe("Weitere Aktionen");
    for (const { id, availability } of states) {
      const ax = app.accessibility(`id:${id}`);
      if (availability === "missing" || availability === "browser" || availability === "foreign" || availability === "space") {
        expect(app.count(`id:${id}`)).toBe(0);
      } else {
        expect(ax?.role).toBe("menuitem");
        expect(ax?.label).toBe(label);
      }
    }
  });

  test("changing the platform label still reveals the same workspace path", async () => {
    for (const [platform, name] of [["mac", "Im Finder anzeigen"], ["windows", "In Datei-Explorer öffnen"]] as const) {
      const app = await openMenu();
      await play(app, `label-${platform}`);
      expect(app.accessibility(item("base"))?.label).toBe(name);
      expect(revealCount(app, "base")).toBe(0);
      await app.press(item("base"));
      expect(revealCount(app, "base")).toBe(1);
    }
  });

  test("a disabled reveal does nothing", async () => {
    const app = await openMenu();
    expect(app.accessibility(item("disabled"))?.disabled).toBe(true);
    await app.press(item("disabled")).catch(() => undefined);
    expect(revealCount(app, "disabled")).toBe(0);
    expect(app.shows(item("base"))).toBe(true);
  });

  test("the keyboard reveals the highlighted row once and closes the menu", async () => {
    const app = await openMenu();
    await play(app, "keyboard-revealed");
    expect(revealCount(app, "base")).toBe(0);
    expect(revealCount(app, "disabled")).toBe(0);
    expect(revealCount(app, "narrow")).toBe(1);
    await app.waitFor(item("base"), { state: "gone" });
  });

  test("press reveals the original path once and closes the menu", async () => {
    const app = await openMenu();
    await play(app, "pointer-revealed");
    expect(revealCount(app, "base")).toBe(1);
    await app.waitFor(item("base"), { state: "gone" });
    expect(app.shows(item("error"))).toBe(false);
  });

  test("Escape cancels without revealing and the menu can open again", async () => {
    const dismissed = await openMenu();
    await play(dismissed, "dismissed");
    await dismissed.waitFor(item("base"), { state: "gone" });
    expect(revealCount(dismissed, "base")).toBe(0);
    const reopened = await openMenu();
    await play(reopened, "reopened");
    expect(reopened.shows(item("base"))).toBe(true);
    expect(revealCount(reopened, "base")).toBe(0);
  });

  test("only a rejected reveal shows the translated failure message", async () => {
    const rejected = await openMenu();
    await play(rejected, "reveal-failed");
    expect(revealCount(rejected, "rejects")).toBe(1);
    expect(rejected.accessibility(item("error"))?.label).toBe(error);
    const unsuccessful = await openMenu();
    await unsuccessful.press(item("unsuccessful"));
    await unsuccessful.waitFor(item("base"), { state: "gone" });
    expect(revealCount(unsuccessful, "unsuccessful")).toBe(1);
    expect(unsuccessful.shows(item("error"))).toBe(false);
  });
});
