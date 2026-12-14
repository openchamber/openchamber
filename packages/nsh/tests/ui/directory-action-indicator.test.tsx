import { expect, open, test, type App } from "nsh/test";

import {
  directoryActionIndicatorFixture as fixture,
  directoryActionIndicatorPhases as phases,
} from "../../src/ui/directory-action-indicator.states";
import hoverDark from "../../units/directory-action-indicator/react.hover-open.dark.layout.json";
import hoverLight from "../../units/directory-action-indicator/react.hover-open.light.layout.json";
import stopping from "../../units/directory-action-indicator/react.stopping.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const { project, worktree } = fixture.directories;
const mark = `id:${project.markId}`;
const tooltip = `id:${project.popupId}`;
const label = hoverLight.nodes.find(({ testID }) => testID === project.popupId)!.text!;
const measure = `${fixture.phaseEvent}:measure`;

function expectBounds(app: App, id: string, shown: boolean) {
  const selector = `id:${id}`;
  if (!shown) {
    expect(app.count(selector)).toBe(0);
    return;
  }
  const captured = stopping.nodes.find(({ testID }) => testID === id)!;
  expect(app.layout(selector)).toMatchObject({ ...captured.bounds, clipped: false, hidden: false });
}

for (const [scheme, hover] of [["light", hoverLight], ["dark", hoverDark]] as const) {
  test(`follows every terminal phase on the same mount (${scheme})`, async () => {
    const app = await openUnit(fixture.id, { colorScheme: scheme }, { phase: "interactive" });
    for (const [index, phase] of phases.entries()) {
      if (index > 0) await app.keyboard.press("f8");
      expectBounds(app, fixture.id, true);
      expectBounds(app, project.markId, phase.project);
      expectBounds(app, worktree.markId, phase.worktree);
      expect(app.count(tooltip)).toBe(0);
      expect(app.count(`id:${worktree.popupId}`)).toBe(0);
    }
  });

  test(`shows the active tooltip on hover and dismisses it on leave and Escape (${scheme})`, async () => {
    const app = await openUnit(fixture.id, { platform: "linux", colorScheme: scheme, clock: {} });
    expect(app.accessibility(mark)).toMatchObject({ role: "image", name: label });
    await app.keyboard.press("tab");
    await app.wait(700);
    expect(app.shows(tooltip)).toBe(false);

    await app.hover(mark);
    await app.wait(399);
    expect(app.shows(tooltip)).toBe(false);
    await app.wait(301);
    expect(app.texts()).toContain(label);
    expectReferenceBoxes(app, hover);
    const captured = hover.nodes.find(({ testID }) => testID === project.popupId)!;
    const tip = app.layout(tooltip)!;
    expect(tip.y).toBe(captured.bounds.y);
    expect(Math.abs(tip.x + tip.width / 2 - (captured.bounds.x + captured.bounds.width / 2))).toBeLessThan(1);
    expect(app.spanStyle(`text:${label}`)).toMatchObject({
      color: captured.color,
      fontSize: captured.font.size,
      fontWeight: captured.font.weight,
      lineHeight: captured.font.lineHeight,
    });

    await app.hover("id:fixture");
    await app.wait(300);
    expect(app.shows(tooltip)).toBe(false);
    await app.hover(mark);
    await app.wait(700);
    expect(app.shows(tooltip)).toBe(true);
    await app.keyboard.press("escape");
    await app.wait(300);
    expect(app.shows(tooltip)).toBe(false);
    expectBounds(app, project.markId, true);
  });

  test(`ignores a short touch and closes the long-press tooltip after release (${scheme})`, async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios",
      colorScheme: scheme,
      clock: {},
      host: { params: { unit: fixture.id } },
    });
    const still = { x: 0, y: 0 };
    await app.drag(mark, still, { hold: 100 });
    await app.wait(700);
    expect(app.shows(tooltip)).toBe(false);

    await app.dragAndHold(mark, still, { hold: 600 });
    await app.wait(1800);
    expect(app.texts()).toContain(label);
    expectReferenceBoxes(app, hover);
    await app.drop();
    expect(app.shows(tooltip)).toBe(true);
    await app.wait(1800);
    expect(app.shows(tooltip)).toBe(false);
  });
}

test("500 active marks do not reread their projection for 1000 chunks or a worktree start", async () => {
  const app = await openUnit(fixture.id, {}, { scale: "500" });
  let requests = 0;
  const readMetrics = async () => {
    const key = `${measure}:${++requests}`;
    await app.keyboard.press("f9");
    await app.waitUntil(() => app.storage()[key] !== undefined);
    const metrics: { reads: number; sequence: number } = JSON.parse(app.storage()[key]);
    return metrics;
  };
  expect(app.count(mark)).toBe(500);
  const before = await readMetrics();
  expect(before.reads).toBeGreaterThanOrEqual(500);

  await app.keyboard.press("f8");
  expect(await readMetrics()).toEqual({ reads: before.reads, sequence: 999 });
  expect(app.count(mark)).toBe(500);
  await app.keyboard.press("f8");
  expect(await readMetrics()).toEqual({ reads: before.reads, sequence: 999 });
  expect(app.count(mark)).toBe(500);

  await app.keyboard.press("f8");
  expect(app.count(mark)).toBe(500);
  await app.keyboard.press("f8");
  expect(app.count(mark)).toBe(0);
  expect((await readMetrics()).reads).toBeGreaterThan(before.reads);
});
