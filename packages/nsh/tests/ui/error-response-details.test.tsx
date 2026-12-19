import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { errorResponseDetailsStates } from "../../src/ui/error-response-details.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/error-response-details/react.dark.layout.json";
import reactLight from "../../units/error-response-details/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "error-response-details";
const show = "Show response details";
const hide = "Hide response details";
const formattedJson = `{
  "error": {
    "code": 429,
    "message": "Rate limit reached"
  },
  "retryAfter": 30
}`;

describe("ErrorResponseDetails", () => {
  test("opens and closes the same disclosure, mounting the formatted body only while expanded", async () => {
    const app = await openUnit(unit, {}, { case: "response-reclosed", interactive: "true" });
    const trigger = "id:response-reclosed-trigger";
    const frame = "id:response-reclosed-frame";
    expect(app.accessibility(trigger)?.role).toBe("button");
    expect(app.accessibility(trigger)?.name).toBe(show);
    expect(app.accessibility(trigger)?.expanded).toBe(false);
    expect(app.count(frame)).toBe(0);

    await app.press(trigger);
    expect(app.accessibility(trigger)?.name).toBe(hide);
    expect(app.accessibility(trigger)?.expanded).toBe(true);
    expect(app.count(frame)).toBe(1);
    expect(app.texts()).toContain(formattedJson);

    await app.press(trigger);
    expect(app.accessibility(trigger)?.name).toBe(show);
    expect(app.accessibility(trigger)?.expanded).toBe(false);
    expect(app.count(frame)).toBe(0);
    expect(app.texts()).not.toContain(formattedJson);
  });

  test("keeps raw response text, including blank lines and consecutive spaces", async () => {
    const app = await openUnit(unit, {}, { case: "response-raw" });
    expect(app.texts()).toContain("503 Service Unavailable\n\nRetry-After:  30 seconds");
  });

  test("replaces the body while open and keeps the new body after reopening", async () => {
    const app = await openUnit(unit, {}, { case: "response-updated", interactive: "true" });
    const trigger = "id:response-updated-trigger";
    const replacement = "504 Gateway Timeout\nThe upstream request expired.";

    await app.press(trigger);
    expect(app.texts()).toContain(formattedJson);
    await app.press("id:response-updated-replace-body");
    expect(app.accessibility(trigger)?.expanded).toBe(true);
    expect(app.texts()).toContain(replacement);
    expect(app.texts()).not.toContain(formattedJson);

    await app.press(trigger);
    expect(app.texts()).not.toContain(replacement);
    await app.press(trigger);
    expect(app.texts()).toContain(replacement);
  });

  test("scrolls the long response inside its fixed viewport and resets on reopen", async () => {
    const state = errorResponseDetailsStates.find(({ id }) => id === "response-long-top")!;
    const app = await openUnit(unit, {}, { case: state.id, interactive: "true" });
    const trigger = `id:${state.id}-trigger`;
    const viewport = `id:${state.id}-body`;
    const text = `${viewport} >> text:${state.body}`;

    await app.press(trigger);
    const initial = app.layout(text)!;
    expect(app.layout(viewport)?.height).toBe(240);
    expect(initial.clipped).toBe(true);
    await app.scroll(viewport, 96);
    expect(app.layout(text)?.x).toBe(initial.x);
    expect(app.layout(text)?.y).toBe(initial.y - 96);
    expect(app.layout(viewport)?.height).toBe(240);

    await app.press(trigger);
    expect(app.count(viewport)).toBe(0);
    await app.press(trigger);
    expect(app.layout(text)?.y).toBe(initial.y);
  });

  test("the frozen scrolled case starts 96 points below the top case", async () => {
    const app = await openUnit(unit);
    const longCases = errorResponseDetailsStates.filter(({ scrollTop }) => scrollTop !== undefined);
    const bodyOffsets = longCases.map(({ id, body }) => {
      const viewport = `id:${id}-body`;
      return app.layout(`${viewport} >> text:${body}`)!.y - app.layout(viewport)!.y;
    });
    expect(bodyOffsets[0] - bodyOffsets[1]).toBe(96);
  });

  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the response heights and applies the muted fill at 30% (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const mutedFill = `${theme.cssVars[scheme].muted.slice(0, 7)}4d`;
      for (const node of reference.nodes.filter(({ testID }) => testID.endsWith("-frame") || testID.endsWith("-body"))) {
        const id = `id:${node.testID}`;
        expectReactBox({ id: node?.testID, height: app.layout(id)?.height }, { id: node?.testID, height: node.bounds.height });
        expect(app.layout(id)?.width).toBe(node.bounds.width);
        expect(app.viewStyle(id)?.backgroundColor ?? null).toBe(node.testID.endsWith("-frame") ? mutedFill : null);
      }
    });
  }
});
