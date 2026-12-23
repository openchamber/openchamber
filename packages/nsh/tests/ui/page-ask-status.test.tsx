import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { pageAskStatusStates } from "../../src/ui/page-ask-status.states";
import reactDark from "../../units/page-ask-status/react.dark.layout.json";
import reactLight from "../../units/page-ask-status/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "page-ask-status";
const dot = "id:page-ask-waiting-dot";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches the frozen statuses and bounds in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme, clock: {} });
    expect(app.texts()).toEqual(reference.nodes.flatMap(node => node.text ? [node.text] : []));
    expect(app.layout("id:fixture")?.width).toBe(reference.root.width);
    expect(app.layout("id:fixture")?.height).toBe(reference.root.height);
    expect(app.count("id:page-ask-unknown-kind")).toBe(0);
    expect(app.accessibility(dot)).toBeNull();
    expect(app.viewStyle(dot)?.effectiveOpacity).toBe(1);
    await app.clock?.runFor(1000);

    for (const node of reference.nodes) {
      if (node.testID === "page-ask-unknown-kind-case") {
        const lastRow = app.layout("id:page-ask-undelivered-case")!;
        const fixture = app.layout("id:fixture")!;
        expect(lastRow.y + lastRow.height).toBe(node.bounds.y);
        expect(fixture.y + fixture.height - (lastRow.y + lastRow.height)).toBe(16);
        continue;
      }
      const selector = `id:${node.testID}`;
      const layout = app.layout(selector);
      expectReactBox({ id: node.testID, y: layout?.y, height: layout?.height }, {
        id: node.testID, y: node.bounds.y, height: node.bounds.height,
      });
      if (!node.testID.endsWith("-suffix")) expect(layout?.x).toBe(node.bounds.x);
      if (!node.text) expect(layout?.width).toBe(node.bounds.width);
      const style = app.viewStyle(selector);
      expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
      expect(Math.abs((style?.effectiveOpacity ?? NaN) - node.effectiveOpacity)).toBeLessThan(0.000001);
      if (node.text) {
        const span = app.spanStyle(`text:${node.text}`);
        expect([span.color, span.fontSize, span.fontWeight, span.lineHeight]).toEqual([
          node.color, node.font.size, node.font.weight, node.font.lineHeight,
        ]);
      }
    }

    const label = app.layout("id:page-ask-undelivered-label")!;
    const suffix = app.layout("id:page-ask-undelivered-suffix")!;
    expect(label.x + label.width + 6).toBe(suffix.x);
    expect(suffix.x + suffix.width).toBe(reference.root.width - 16);
    await app.clock?.runFor(1000);
    expect(app.viewStyle(dot)?.effectiveOpacity).toBe(1);
  });
}

test("updates one mounted status through every outcome and summary override", async () => {
  const app = await openUnit(unit, { clock: {} }, { live: "true" });
  await app.press("id:toggle-summary");
  expect(app.texts().some(text => text.trimEnd() === "Answered:")).toBe(true);
  expect(app.count("id:live-status-dot")).toBe(0);
  await app.press("id:toggle-summary");

  for (const { id } of pageAskStatusStates) {
    const expected = reactLight.nodes.find(node => node.testID === `page-ask-${id}-label`);
    expect(app.count("id:live-status")).toBe(expected ? 1 : 0);
    if (expected?.text) expect(app.shows(`id:live-status >> text:${expected.text}`)).toBe(true);
    expect(app.count("id:live-status-dot")).toBe(id === "waiting" ? 1 : 0);
    expect(app.count("id:live-status-suffix")).toBe(id === "undelivered" ? 1 : 0);
    await app.press("id:advance-status");
  }
  expect(app.viewStyle("id:live-status-dot")?.effectiveOpacity).toBe(1);
});

test("hovering the truncated answer reveals the full summary", async () => {
  const app = await openUnit(unit, { clock: {}, platform: "linux" });
  const answer = reactLight.nodes.find(node => node.testID === "page-ask-undelivered-label")!.text!;
  const tooltip = "id:page-ask-undelivered-tooltip";
  expect(app.shows(tooltip)).toBe(false);
  await app.hover("id:page-ask-undelivered-label");
  await app.clock?.runFor(600);
  expect(app.shows(`${tooltip} >> text:${answer}`)).toBe(true);
});
