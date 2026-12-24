import { describe, expect, test } from "nsh/test";

import {
  MOBILE_TOASTER_DURATION_MS,
  MOBILE_TOASTER_HEIGHT,
  mobileToasterState,
  mobileToasterStates,
} from "../../src/ui/mobile-toaster.states";
import interactions from "../../units/mobile-toaster/interactions.json";
import reactDark from "../../units/mobile-toaster/react.dark.layout.json";
import reactLight from "../../units/mobile-toaster/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

function openBanner(id = "mobile-toaster-base", duration = MOBILE_TOASTER_DURATION_MS) {
  const { width } = mobileToasterState(id);
  return openUnit("mobile-toaster", { width, height: MOBILE_TOASTER_HEIGHT, clock: {} }, {
    state: id,
    duration: String(duration),
  });
}

describe("MobileToaster", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's banner height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit("mobile-toaster", { colorScheme: scheme, clock: {} });
      await app.clock?.runFor(500);
      expect(app.count("id:mobile-toaster-base")).toBe(1);
      expect(react.nodes.some((node: { testID?: string | null }) => node.testID === "mobile-toaster-base")).toBe(true);
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("anchors the banner 16 points below the native safe area", async () => {
    const app = await openUnit("mobile-toaster", { width: 390, safeArea: { top: 44 }, clock: {} });
    await app.clock?.runFor(500);
    expect(app.layout("id:mobile-toaster-base")?.y).toBe(60);
  });

  test("follows a live viewport pan and returns when the keyboard closes", async () => {
    const app = await openBanner();
    const banner = "id:mobile-toaster-base";
    await app.clock?.runFor(500);
    expect(app.layout(banner)?.y).toBe(16);
    await app.host.send("mobile-toaster-pan", 312.4);
    expect(app.layout(banner)?.y).toBe(328);
    await app.host.send("mobile-toaster-pan", -0.5);
    expect(app.layout(banner)?.y).toBe(16);
    await app.host.send("mobile-toaster-pan", 0);
    expect(app.layout(banner)?.y).toBe(16);
  });

  for (const state of mobileToasterStates) {
    test(`renders ${state.id} from its fixture inputs`, async () => {
      const app = await openBanner(state.id);
      expect(app.count(`id:${state.id}-frame`)).toBe(1);
      if (!state.kind) {
        expect(app.count("role:alert")).toBe(0);
        return;
      }

      await app.waitFor(`id:${state.id}`);
      await app.clock?.runFor(500);
      const box = app.layout(`id:${state.id}`);
      const close = app.layout(`id:${state.id}-close`);
      expect(box?.y).toBe(16 + (state.safeAreaTop ?? 0) + Math.max(0, Math.round(state.visualViewportOffsetTop ?? 0)));
      if (state.id === "mobile-toaster-narrow") {
        expect(box?.x).toBe(16);
        expect(box?.width).toBe(state.width - 32);
      }
      if (state.kind === "loading") {
        expect(app.count(`id:${state.id}-icon`)).toBe(1);
        expect(close).toBeNull();
        return;
      }

      expect(app.accessibility(`id:${state.id}-close`)).toMatchObject({
        role: "button", name: state.locale === "ar" ? "إغلاق" : "Close",
      });
      if (state.locale) {
        const icon = app.layout(`id:${state.id}-icon`);
        expect(icon?.x ?? 0).toBeGreaterThan(close?.x ?? 0);
      }
      if (state.actions) {
        expect(app.accessibility(`id:${state.id}-action`)).toMatchObject({ role: "button", name: "Download" });
        expect(app.accessibility(`id:${state.id}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
      } else if (state.kind === "error" || state.kind === "warning") {
        expect(app.accessibility(`id:${state.id}-action`)).toMatchObject({ role: "button", name: "Copy" });
      }
    });
  }

  for (const { id, from, steps } of interactions) {
    test(`plays ${id}`, async () => {
      const app = await openBanner(from);
      await app.clock?.runFor(500);
      let pressed: string | undefined;
      for (const step of steps) {
        if ("press" in step && step.press) {
          pressed = step.press;
          await app.press(`id:${step.press}`);
        }
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const viewportPan = id === "mobile-toaster-pan-by-keyboard" || id === "mobile-toaster-pan-reset";
      const stays = id === "mobile-toaster-close-hover" || viewportPan;
      if (viewportPan) expect(app.layout(`id:${from}`)?.y).toBe(id === "mobile-toaster-pan-by-keyboard" ? 328 : 16);
      expect(app.count(`id:${from}`)).toBe(stays ? 1 : 0);
      expect(probeCount(app, "dismissed")).toBe(stays ? 0 : 1);
      expect(probeCount(app, "action")).toBe(pressed?.endsWith("-action") ? 1 : 0);
      expect(probeCount(app, "cancel")).toBe(pressed?.endsWith("-cancel") ? 1 : 0);
    });
  }

  test("hover holds the timer; leaving lets the banner expire", async () => {
    const app = await openBanner("mobile-toaster-base", 10_000);
    const banner = "id:mobile-toaster-base";
    await app.clock?.runFor(500);
    await app.hover(banner);
    await app.clock?.runFor(12_000);
    expect(app.count(banner)).toBe(1);
    await app.hover("id:mobile-toaster-base-frame");
    await app.clock?.runFor(10_000);
    await app.waitFor("id:mobile-toaster-base-dismissed");
    expect(app.count(banner)).toBe(0);
  });

  test("a loading toast does not auto-dismiss or expose a close press", async () => {
    const app = await openBanner("mobile-toaster-loading", 4000);
    await app.clock?.runFor(5000);
    expect(app.count("id:mobile-toaster-loading")).toBe(1);
    expect(app.count("id:mobile-toaster-loading-close")).toBe(0);
    expect(probeCount(app, "dismissed")).toBe(0);
  });
});
