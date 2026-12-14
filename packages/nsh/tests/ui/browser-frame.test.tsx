import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { BROWSER_FRAME_LATE_LOAD_MS, BROWSER_FRAME_WAIT_MS, browserFrameStates } from "../../src/ui/browser-frame.states";
import reactDark from "../../units/browser-frame/react.dark.layout.json";
import reactLight from "../../units/browser-frame/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "browser-frame";
const loading = "browser-frame-loading";
const waiting = "browser-frame-waiting";
const loaded = "browser-frame-loaded";

const barOpacity = (app: App, id: string) => Number(app.viewStyle(`id:${id}-bar`)?.opacity?.toFixed(3));

describe("BrowserFrame", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.count(`id:${loaded}-progress`) === 0);
      for (const { id } of browserFrameStates) {
        for (const testID of [`${id}-frame`, id, `${id}-progress`, `${id}-bar`]) {
          const selector = `id:${testID}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect({ testID, count: app.count(selector) }).toEqual({ testID, count: expected ? 1 : 0 });
          if (!expected) continue;

          const height = app.layout(selector)?.height;
          const tolerance = Number.isInteger(expected.bounds.height) ? 0 : 0.5;
          expect({ testID, heightMatches: height !== undefined && Math.abs(height - expected.bounds.height) <= tolerance })
            .toEqual({ testID, heightMatches: true });
          const style = app.viewStyle(selector);
          expect({ testID, fill: style?.backgroundColor ?? null }).toEqual({ testID, fill: expected.background });
          expect({ testID, opacity: Number(style?.effectiveOpacity?.toFixed(3)) })
            .toEqual({ testID, opacity: expected.effectiveOpacity });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the frame and the progress indicator in the current locale", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(`id:${loading}-progress`)?.label === "جارٍ التحميل…");
    expect(app.accessibility(`id:${loading}-progress`)).toMatchObject({ role: "progressbar", label: "جارٍ التحميل…" });
    expect(app.accessibility(`id:${loading}`)).toMatchObject({ role: "group", label: "المتصفح" });
    const rtl = browserFrameStates.find(({ direction }) => direction === "rtl");
    expect(app.accessibility(`id:${rtl?.id}`)).toMatchObject({ role: "group", label: rtl?.props.title });
    expect(app.accessibility("role:button")).toBeNull();
  });

  test("a zero wait starts quiet, keeps its source, and clears on a late load", async () => {
    const app = await openUnit(unit, { clock: {} }, { animate: "true" });
    const progress = `id:${waiting}-progress`;
    expect(app.count(progress)).toBe(1);
    expect(barOpacity(app, waiting)).toBe(0.4);
    expect(probeCount(app, `${waiting}:src:about:blank`)).toBe(1);

    await app.clock?.runFor(BROWSER_FRAME_LATE_LOAD_MS);
    expect(app.count(progress)).toBe(0);
    expect(app.count(`id:${waiting}`)).toBe(1);
    expect(probeCount(app, `${waiting}:src:about:blank`)).toBe(1);
  });

  test("the strip blinks, settles, and releases the shared clock before the frame loads", async () => {
    const app = await openUnit(unit, { clock: {}, reducedMotion: false }, { animate: "true" });
    expect(barOpacity(app, loading)).toBe(1);
    await app.clock?.runFor(1000);
    expect(barOpacity(app, loading)).toBe(0.4);
    await app.clock?.runFor(1000);
    expect(barOpacity(app, loading)).toBe(1);
    await app.clock?.runFor(BROWSER_FRAME_WAIT_MS - 2000 + 500);
    expect(barOpacity(app, loading)).toBe(0.4);
    expect(probeCount(app, "browser-frame-clock-phase-0")).toBe(1);
    await app.clock?.runFor(500);
    expect(barOpacity(app, loading)).toBe(0.4);
    await app.clock?.runFor(BROWSER_FRAME_LATE_LOAD_MS - BROWSER_FRAME_WAIT_MS - 1000);
    expect(app.count(`id:${loading}-progress`)).toBe(0);
    expect(app.count(`id:${loading}`)).toBe(1);
  });

  test("reduced motion keeps the loading phase bright but still dims after the deadline", async () => {
    const app = await openUnit(unit, { clock: {}, reducedMotion: true }, { animate: "true" });
    await app.clock?.runFor(1000);
    expect(barOpacity(app, loading)).toBe(1);
    await app.clock?.runFor(BROWSER_FRAME_WAIT_MS - 1000);
    expect(barOpacity(app, loading)).toBe(0.4);
  });
});
