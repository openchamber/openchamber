import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { workStatusSectionListStates } from "../../src/ui/work-status-section-list.states";
import reactDark from "../../units/work-status-section-list/react.dark.layout.json";
import reactLight from "../../units/work-status-section-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "work-status-section-list";
const target = (suffix: string) => `id:${unit}-${suffix}`;

describe("WorkStatusSectionList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-section-list", { colorScheme: scheme });
      for (const { id } of workStatusSectionListStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("work-status-section-list");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("section order keeps an extension on either side of a primary section", async () => {
    const app = await openUnit(unit);
    const summary = app.layout(target("ordered-ext:summary"));
    const monitor = app.layout(target("ordered-ext:monitor"));
    if (!summary || !monitor) throw new Error("The ordered extension sections did not draw");
    expect(summary.y).toBeLessThan(monitor.y);
    expect(app.count(target("hidden-ext:summary"))).toBe(0);
    expect(app.count(target("hidden-ext:monitor"))).toBe(1);
    expect(app.count(target("missing-ext:gone"))).toBe(0);
    expect(app.count(target("projectless-ext:summary"))).toBe(0);
    expect(app.count(target("projectless-ext:monitor"))).toBe(1);
  });

  test("only visible sessions with a shown context section demand the session record", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => probeCount(app, `${unit}-context:demand:ses_a`) === 1);
    expect(probeCount(app, `${unit}-context-closing:demand:ses_a`)).toBe(0);
    expect(probeCount(app, `${unit}-all-hidden:demand:ses_a`)).toBe(0);
    expect(probeCount(app, `${unit}-no-session:demand:ses_a`)).toBe(0);
  });

  test("closing retains the source, switching clears it, and the old action cannot refresh", async () => {
    const app = await openUnit(unit, {}, { scenario: "source-lifecycle" });
    const refresh = "role:button[Refresh ses_a]";
    await app.waitFor(refresh);
    await app.press(target("monitor-hide"));
    expect(app.texts()).toContain("Rows of ses_a");
    expect(app.accessibility(refresh)?.disabled).toBe(false);
    await app.press(refresh);
    await app.waitUntil(() => probeCount(app, `${unit}-monitor:action:ses_a:refresh`) === 1);
    expect(app.accessibility(refresh)?.disabled).toBe(true);
    await app.press(target("monitor-switch"));
    expect(app.texts()).not.toContain("Rows of ses_a");
    expect(app.count(refresh)).toBe(0);
    await app.press(target("monitor-finish"));
    await app.press(target("monitor-load"));
    await app.waitFor("role:button[Refresh ses_b]");
    expect(app.texts()).toContain("Rows of ses_b");
    expect(probeCount(app, `${unit}-monitor:refresh:ses_a`)).toBe(0);
    expect(probeCount(app, `${unit}-monitor:refresh:ses_b`)).toBe(0);
  });
});
