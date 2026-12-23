import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { chatViewportError, chatViewportRecap } from "../../src/ui/chat-viewport.states";
import reactDark from "../../units/chat-viewport/react.dark.layout.json";
import reactLight from "../../units/chat-viewport/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "chat-viewport";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("chat viewport", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the transcript frame and fixed slots match React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const part of ["transcript", "transcript-history-header", "transcript-tail", "transcript-fade-end"]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => `id:${node.testID}` === target(part));
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(target(part))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id: target(part), fill: app.viewStyle(target(part))?.backgroundColor ?? null }, {
          id: target(part), fill: expected?.background,
        });
      }
      const prompt = "Review release notes 1";
      expect(app.texts()).toContain(prompt);
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(prompt))).toBe(true);
    });
  }

  test("placeholder and desktop expanded composer hide the retained transcript", async () => {
    const placeholder = await openCase("placeholder");
    expect(placeholder.texts()).toContain("Transcript is loading");
    expect(placeholder.count(target("placeholder-messages"))).toBe(0);
    const nullPlaceholder = await openCase("null-placeholder");
    expect(nullPlaceholder.count(target("null-placeholder-messages"))).toBe(0);
    const desktop = await openCase("expanded-desktop");
    expect(desktop.count(target("expanded-desktop-messages"))).toBe(0);
  });

  test("the history header keeps its height as its named button loads", async () => {
    const app = await openCase("history");
    const load = target("history-load-older");
    expect(app.accessibility(load)?.role).toBe("button");
    expect(app.accessibility(load)?.name).toBe(t("chat.history.loadOlder"));
    expect(app.accessibility(load)?.disabled).toBe(false);
    expect(app.layout(target("history-history-header"))?.height).toBe(48);
    await app.press(load);
    expect(probeCount(app, `${unit}-history:older:viewport-original`)).toBe(1);
    expect(app.accessibility(load)?.disabled).toBe(true);
    await app.press(load);
    expect(probeCount(app, `${unit}-history:older:viewport-original`)).toBe(1);
    expect(app.layout(target("history-history-header"))?.height).toBe(48);
    const starting = await openCase("loading-older");
    expect(starting.accessibility(target("loading-older-load-older"))?.disabled).toBe(true);
  });

  test("composer clearance reserves the measured band without inserting a message", async () => {
    const mobile = await openCase("mobile");
    expect(mobile.layout(target("mobile-tail"))?.height).toBe(40);
    const floating = await openCase("floating");
    expect(floating.layout(target("floating-tail"))?.height).toBe(204);
    expect(floating.texts().join(" ")).toContain(chatViewportRecap);
    const working = await openCase("working");
    expect(working.layout(target("working-tail"))?.height).toBe(250);
    expect(working.layout(target("working-fade-end"))?.height).toBe(254);
  });

  test("a pending timeline stays transparent until the owner reveals it", async () => {
    const app = await openCase("pending");
    const timeline = target("pending-timeline");
    expect(app.viewStyle(timeline)?.effectiveOpacity).toBe(0);
    await app.press(target("pending-reveal"));
    expect(app.viewStyle(timeline)?.effectiveOpacity).toBe(1);
  });

  test("switching captures outgoing position and registers the visible session key", async () => {
    const app = await openCase("history");
    await app.press(target("history-switch"));
    expect(probeCount(app, `${unit}-history:capture`)).toBe(1);
    expect(probeCount(app, `${unit}-history:register:viewport-next`)).toBeGreaterThan(0);
    await app.press(target("history-load-older"));
    expect(probeCount(app, `${unit}-history:older:viewport-next`)).toBe(1);
  });

  test("footer content and prompt navigation depend on the scoped inputs", async () => {
    const forms = await openCase("forms");
    expect(forms.texts()).toContain("Review scope");
    const error = await openCase("error");
    expect(error.texts().join(" ")).toContain(chatViewportError);
    const short = await openCase("navigator-short");
    expect(short.count(target("navigator-short-navigator"))).toBe(0);
    const navigator = await openCase("navigator");
    expect(navigator.count(target("navigator-navigator"))).toBe(1);
  });
});
