import { describe, expect, test } from "nsh/test";
import type { App, ColorScheme } from "nsh/test";

import { gitSidebarColumnStates } from "../../src/ui/git-sidebar-column.states";
import interactions from "../../units/git-sidebar-column/interactions.json";
import reactDark from "../../units/git-sidebar-column/react.dark.layout.json";
import reactLight from "../../units/git-sidebar-column/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const BASE = "git-sidebar-column-base";
const BASE_GRIP = `id:${BASE}-grip`;
const NARROW = "git-sidebar-column-narrow";
const LABEL = "Redimensionner la barre latérale Git";

async function openSidebar(colorScheme: ColorScheme = "light") {
  const app = await openUnit("git-sidebar-column", { colorScheme });
  await app.waitUntil(() => app.accessibility(BASE_GRIP)?.name === LABEL);
  return app;
}

function expectWidths(app: App, widths: number[]) {
  expect(probeCount(app, "git-sidebar-width-change")).toBe(widths.length);
  for (const width of widths) expect(probeCount(app, `git-sidebar-width:${width}`)).toBe(1);
}

describe("GitSidebarColumn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames, sidebars, grips and content match React's heights and fills, ${scheme}`, async () => {
      const app = await openSidebar(scheme);
      expectReferenceBoxes(app, react);
    });
  }

  test("shows React's texts and names each width control in the current locale", async () => {
    const app = await openSidebar();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id } of gitSidebarColumnStates) {
      const grip = `id:${id}-grip`;
      expect(app.accessibility(grip)?.role).toBe("adjustable");
      expect(app.accessibility(grip)?.name).toBe(LABEL);
      expect(app.accessibility(grip)?.value).toContain("520");
    }
    expect(app.layout(`id:${NARROW}`)?.width).toBe(360);
    expect(app.layout(`id:${NARROW}-diff`)?.width).toBe(360);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openSidebar();
      const grip = `id:${interaction.from}-grip`;
      expect(app.layout(grip)).not.toBeNull();
      for (const step of interaction.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else await app.keyboard.press(step.key.toLowerCase());
      }

      switch (interaction.id) {
        case "git-sidebar-column-hover":
          expectReactBox({ id: grip, hover: app.viewStyle(grip)?.backgroundColor }, {
            id: grip, hover: referenceState(reactLight, `${interaction.from}-grip`, "hover"),
          });
          expectWidths(app, []);
          break;
        case "git-sidebar-column-focus":
          expect(app.viewStyle(grip)?.backgroundColor).toBeTruthy();
          expectWidths(app, []);
          break;
        case "git-sidebar-column-keyboard":
          expectWidths(app, [536, 472]);
          expect(app.layout(`id:${BASE}`)?.width).toBe(472);
          break;
        case "git-sidebar-column-keyboard-limits":
          expectWidths(app, [200, 560, 290]);
          expect(app.layout(`id:${BASE}`)?.width).toBe(290);
          break;
        case "git-sidebar-column-narrow-keyboard":
          expectWidths(app, [344]);
          expect(app.layout(`id:${NARROW}`)?.width).toBe(344);
          expect(app.layout(`id:${BASE}`)?.width).toBe(344);
          break;
        case "git-sidebar-column-rtl-keyboard":
          expectWidths(app, [536]);
          expect(app.layout(`id:${interaction.from}`)?.width).toBe(536);
          break;
        default:
          expectWidths(app, []);
          expect(app.layout(`id:${BASE}`)?.width).toBe(520);
      }
    });
  }

  test("a click on a constrained grip preserves the saved width", async () => {
    const app = await openSidebar();
    await app.press(`id:${NARROW}-grip`);
    expectWidths(app, []);
    expect(app.layout(`id:${NARROW}`)?.width).toBe(360);
    expect(app.layout(`id:${BASE}`)?.width).toBe(520);
  });

  test("release outside the grip saves the drag once; double-click restores the default", async () => {
    const app = await openSidebar();
    await app.drag(`id:${NARROW}-grip`, { x: -40, y: -64 });
    expectWidths(app, [320]);
    expect(app.layout(`id:${NARROW}`)?.width).toBe(320);

    await app.press(BASE_GRIP);
    await app.press(BASE_GRIP);
    expectWidths(app, [320, 290]);
    expect(app.layout(`id:${NARROW}`)?.width).toBe(290);
  });

  test("cancelling native pointer capture commits the last width and ends the drag", async () => {
    const app = await openSidebar();
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [
      { type: "down", target: BASE_GRIP, position: { x: 2, y: 48 } },
      { type: "move", position: { x: -38, y: 48 } },
    ] }]);
    expectWidths(app, []);
    expect(app.layout(`id:${BASE}`)?.width).toBe(480);

    await app.touch([{ id: 1, actions: [{ type: "cancel" }] }]);
    expectWidths(app, [480]);
    await app.hover(BASE_GRIP);
    expect(app.layout(`id:${BASE}`)?.width).toBe(480);
    expectReactBox({ id: BASE_GRIP, hover: app.viewStyle(BASE_GRIP)?.backgroundColor }, {
      id: BASE_GRIP, hover: referenceState(reactLight, `${BASE}-grip`, "hover"),
    });
  });
});
