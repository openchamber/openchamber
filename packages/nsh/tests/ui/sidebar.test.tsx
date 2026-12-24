import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { SIDEBAR_ACTION_LABEL, SIDEBAR_DISABLED_LABEL, SIDEBAR_TOGGLE_LABEL, sidebarStates } from "../../src/ui/sidebar.states";
import interactions from "../../units/sidebar/interactions.json";
import reactDark from "../../units/sidebar/react.dark.layout.json";
import reactLight from "../../units/sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

async function play(app: App, id: string) {
  const scenario = interactions.find((entry) => entry.id === id);
  if (!scenario) throw new Error(`Missing sidebar interaction: ${id}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("Sidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar", { colorScheme: scheme });
      for (const { id, isMobile } of sidebarStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (isMobile) {
          expect(expected).toBeUndefined();
          expect(app.shows(`id:${id}`)).toBe(false);
          continue;
        }
        if (!expected) throw new Error(`Expected ${id} in the React fixture`);
        const native = app.layout(`id:${id}`);
        expect({ id, width: native?.width ?? 0 }).toEqual({ id, width: expected.bounds.width });
        // A panel of no width draws nothing itself. What is on screen is the pane that peeks out of it, or nothing while closed.
        const drawn = native ? id : `${id}-pane`;
        const box = app.layout(`id:${drawn}`);
        if (!native && !box) {
          expect(app.shows(`id:${id}-toggle`)).toBe(true);
          continue;
        }
        const reference = react.nodes.find((node: { testID: string | null }) => node.testID === drawn);
        if (!reference) throw new Error(`Expected ${drawn} in the React fixture`);
        expectReactBox({ id: drawn, height: box?.height, fill: app.viewStyle(`id:${drawn}`)?.backgroundColor ?? null }, {
          id: drawn, height: reference.bounds.height, fill: reference.background,
        });
      }
    });

    test(`hover paints the otherwise transparent resize grip, ${scheme}`, async () => {
      const app = await openUnit("sidebar", { colorScheme: scheme });
      const rest = app.viewStyle("id:sidebar-open-resize-grip")?.backgroundColor;
      await play(app, "sidebar-resize-hovered");
      await app.waitUntil(() => app.viewStyle("id:sidebar-open-resize-grip")?.backgroundColor !== rest);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the resize grip, content controls and toggle have accessible names; closed and mobile panels lack a grip", async () => {
    const app = await openUnit("sidebar");
    const grip = app.accessibility("id:sidebar-open-resize");
    expect(grip?.role).toBe("adjustable");
    expect(grip?.name).toBe(t("sidebar.resize.leftPanelAria"));
    for (const [id, key] of [
      ["sidebar-open-action", SIDEBAR_ACTION_LABEL],
      ["sidebar-open-disabled", SIDEBAR_DISABLED_LABEL],
      ["sidebar-closed-toggle", SIDEBAR_TOGGLE_LABEL],
    ] as const) {
      expect(app.accessibility(`id:${id}`)?.role).toBe("button");
      expect(app.accessibility(`id:${id}`)?.name).toBe(t(key));
    }
    expect(app.shows("id:sidebar-closed-action")).toBe(false);
    expect(app.shows("id:sidebar-closed-resize")).toBe(false);
    expect(app.shows("id:sidebar-peek-in-resize")).toBe(false);
    expect(app.shows("id:sidebar-mobile")).toBe(false);
  });

  test("an open sidebar accepts presses once and its disabled child cannot be pressed", async () => {
    const app = await openUnit("sidebar");
    await play(app, "sidebar-child-selected");
    expect(probeCount(app, "sidebar-open:action")).toBe(1);
    await expect(app.press("id:sidebar-open-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "sidebar-open:disabled")).toBe(0);
  });

  test("pressing the toggle opens and closes the sidebar without losing child state", async () => {
    const app = await openUnit("sidebar");
    await play(app, "sidebar-opened-by-press");
    expect(probeCount(app, "sidebar-closed:toggle")).toBe(1);
    await app.press("id:sidebar-closed-action");
    // React draws its closed pane without this button, so its pressed fill comes from the pane that starts selected.
    const activeFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "sidebar-peek-out-action")?.background;
    expectReactBox({ id: "sidebar-closed-action", fill: app.viewStyle("id:sidebar-closed-action")?.backgroundColor ?? null }, {
      id: "sidebar-closed-action", fill: activeFill,
    });
    await app.press("id:sidebar-closed-toggle");
    expect(app.shows("id:sidebar-closed-action")).toBe(false);
    await app.press("id:sidebar-closed-toggle");
    expectReactBox({ id: "sidebar-closed-action", fill: app.viewStyle("id:sidebar-closed-action")?.backgroundColor ?? null }, {
      id: "sidebar-closed-action", fill: activeFill,
    });
    expect(probeCount(app, "sidebar-closed:action")).toBe(1);
    expect(probeCount(app, "sidebar-closed:toggle")).toBe(3);
  });

  test("Tab skips the resize grip and the disabled child; Enter on the toggle opens the sidebar", async () => {
    const app = await openUnit("sidebar");
    await play(app, "sidebar-opened-by-keyboard");
    expect(probeCount(app, "sidebar-closed:toggle")).toBe(1);
    expect(probeCount(app, "sidebar-open:action")).toBe(0);
  });

  test("peeking keeps layout width zero and forwards real pointer entry and exit", async () => {
    const app = await openUnit("sidebar");
    // Headless leaves a view without width out of the layout.
    expect(app.layout("id:sidebar-peek-in")?.width ?? 0).toBe(0);
    expect(app.layout("id:sidebar-peek-in-pane")?.width).toBe(280);
    await play(app, "sidebar-peek-left");
    expect(probeCount(app, "sidebar-peek-in:enter")).toBe(1);
    expect(probeCount(app, "sidebar-peek-in:leave")).toBe(1);
    expect(app.shows("id:sidebar-peek-in-action")).toBe(false);
  });

  test("peek animation completion is forwarded once for each completed animation", async () => {
    const app = await openUnit("sidebar-animated");
    await app.waitUntil(() => probeCount(app, "sidebar-peek-in:animation-end") > 0 && probeCount(app, "sidebar-peek-out:animation-end") > 0);
    expect(probeCount(app, "sidebar-peek-in:animation-end")).toBe(1);
    expect(probeCount(app, "sidebar-peek-out:animation-end")).toBe(1);
  });

  test("resize follows the pointer before committing once on release", async () => {
    const app = await openUnit("sidebar");
    await app.dragAndHold("id:sidebar-open-resize", { x: 40 });
    expect(app.layout("id:sidebar-open")?.width).toBe(320);
    expect(app.layout("id:sidebar-rtl")?.width).toBe(280);
    expect(probeCount(app, "sidebar:width:320")).toBe(0);
    await app.drop();
    expect(app.layout("id:sidebar-rtl")?.width).toBe(320);
    expect(probeCount(app, "sidebar:width:320")).toBe(1);
  });

  test("RTL reverses the drag and resize is clamped at both ends", async () => {
    const app = await openUnit("sidebar");
    await app.drag("id:sidebar-rtl-resize", { x: -240 });
    expect(app.layout("id:sidebar-rtl")?.width).toBe(500);
    expect(probeCount(app, "sidebar:width:500")).toBe(1);
    await app.drag("id:sidebar-open-resize", { x: -300 });
    expect(app.layout("id:sidebar-open")?.width).toBe(264);
    expect(probeCount(app, "sidebar:width:264")).toBe(1);
  });

  test("the titlebar cap follows live width and retains the settled limit", async () => {
    const app = await openUnit("sidebar-titlebar");
    const cap = "id:sidebar-titlebar-cap";
    expect(app.layout(cap)?.width).toBe(280);
    await app.dragAndHold("id:sidebar-open-resize", { x: 60 });
    expect(app.layout(cap)?.width).toBe(340);
    expect(probeCount(app, "sidebar:titlebar:340:true")).toBeGreaterThan(0);
    expect(probeCount(app, "sidebar:width:340")).toBe(0);
    await app.drop();
    expect(app.layout(cap)?.width).toBe(340);
    expect(probeCount(app, "sidebar:titlebar:340:false")).toBe(1);
    expect(probeCount(app, "sidebar:width:340")).toBe(1);
  });

  test("a failed child leaves the resize grip and other sidebars mounted", async () => {
    const app = await openUnit("sidebar-child-error");
    expect(app.shows("id:sidebar-error-resize")).toBe(true);
    expect(app.shows("id:sidebar-open-action")).toBe(true);
    expect(app.shows("id:sidebar-error-text")).toBe(false);
  });
});
