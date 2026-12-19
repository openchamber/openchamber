import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { mobileSessionMetadataStates } from "../../src/ui/mobile-session-metadata.states";
import reactDark from "../../units/mobile-session-metadata/react.dark.layout.json";
import reactLight from "../../units/mobile-session-metadata/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-session-metadata";
const part = (state: string, name: string) => `id:${unit}-${state}-${name}`;

describe("MobileSessionMetadataButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-session-metadata", { colorScheme: scheme });
      for (const { id, open } of mobileSessionMetadataStates) {
        const parts = open ? [id, `${id}-trigger`, `${id}-panel`] : [id, `${id}-trigger`];
        for (const testID of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`The React fixture did not render ${testID}`);
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-session-metadata");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the header button exposes its expanded state and toggles the dialog once per press", async () => {
    const app = await openUnit(unit, {}, { state: `${unit}-closed` });
    const trigger = part("closed", "trigger");
    const button = app.accessibility(trigger);
    expect({ role: button?.role, label: button?.label, expanded: button?.expanded, disabled: button?.disabled }).toEqual({
      role: "button", label: "Open session metadata", expanded: false, disabled: false,
    });
    await app.press(trigger);
    await app.waitFor(part("closed", "panel"));
    expect(app.accessibility(trigger)?.expanded).toBe(true);
    expect(app.accessibility(part("closed", "panel"))?.role).toBe("dialog");
    expect(probeCount(app, `${unit}-closed:open:true`)).toBe(1);
    await app.press(trigger);
    await app.waitUntil(() => app.count(part("closed", "panel")) === 0);
    expect(probeCount(app, `${unit}-closed:open:false`)).toBe(1);
  });

  test("Escape dismisses the opened panel and reports false once", async () => {
    const app = await openUnit(unit, {}, { state: `${unit}-closed` });
    await app.press(part("closed", "trigger"));
    await app.waitFor(part("closed", "panel"));
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(part("closed", "panel")) === 0);
    expect(app.accessibility(part("closed", "trigger"))?.expanded).toBe(false);
    expect(probeCount(app, `${unit}-closed:open:false`)).toBe(1);
  });

  test("pending, compacted, and measured readings stay distinct", async () => {
    const app = await openUnit(unit);
    expect(app.count(part("empty", "context"))).toBe(0);
    expect(app.texts()).toContain("Context usage appears once the session starts.");
    expect(app.count(part("draft", "context"))).toBe(1);
    expect(app.texts().join("\n")).toContain("—/100.0K");
    expect(app.texts().join("\n")).toContain("78.4%");
    expect(app.texts().join("\n")).toContain("108.0%");
    expect(app.accessibility(part("critical", "progress"))?.role).toBe("progressbar");
  });

  test("quota loading, ready, stale and failed branches preserve their own content", async () => {
    const app = await openUnit(unit);
    expect(app.count(part("empty", "usage"))).toBe(0);
    expect(app.count(part("loading", "usage-cards"))).toBe(0);
    expect(app.count(part("usage", "usage-cards"))).toBe(1);
    expect(app.count(part("stale", "usage-cards"))).toBe(1);
    expect(app.texts()).toContain("25%");
    expect(app.texts()).toContain("The provider could not be reached");
  });

  test("remaining mode shows the remaining amount", async () => {
    const app = await openUnit(unit, {}, { usageMode: "remaining" });
    expect(app.texts()).toContain("Remaining");
    expect(app.texts()).toContain("75%");
  });
});
