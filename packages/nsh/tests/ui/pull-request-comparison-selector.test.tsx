import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { template } from "../../src/lib/i18n";
import { pullRequestComparisonSelectorStates } from "../../src/ui/pull-request-comparison-selector.states";
import reactDark from "../../units/pull-request-comparison-selector/react.dark.layout.json";
import reactLight from "../../units/pull-request-comparison-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...pullRequestComparisonSelectorStates];
const part = (state: string, name: string) => `id:pull-request-comparison-selector-${state}-selector-${name}`;
const row = (state: string, number: number) => part(state, `command-upstream/project#${number}`);
const probeOf = (state: string, name: string) => `pull-request-comparison-selector-${state}:${name}`;

describe("PullRequestComparisonSelector", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pull-request-comparison-selector", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the trigger names the picked pull request with its short revision", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    expect(app.texts()).toContain("#12 @abcdef1");
    expect(app.accessibility(part("base", "trigger"))?.label).toBe(template("pullRequestComparison.select"));
  });

  test("opening revalidates the list; picking a row selects it once and closes the picker", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("base", "trigger"));
    expect(probeCount(app, probeOf("base", "revalidate"))).toBe(1);
    expect(app.texts()).toContain("#12 Speed up the diff view");
    expect(app.texts()).toContain("upstream/project · feature-15 → main");
    await app.press(row("base", 15));
    expect(probeCount(app, probeOf("base", "select:15"))).toBe(1);
    expect(app.count(row("base", 12))).toBe(0);
    expect(app.texts()).toContain("#15");
  });

  test("the picked pull request is checked in the list", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("selected", "trigger"));
    expect(app.shows(part("selected", "check-12"))).toBe(true);
    expect(app.count(part("selected", "check-15"))).toBe(0);
  });

  test("while loading the picker says so and lists nothing", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("loading", "trigger"));
    expect(app.texts()).toContain(template("session.githubPrPicker.loading.pullRequests"));
    expect(app.count(row("loading", 12))).toBe(0);
    expect(probeCount(app, probeOf("loading", "revalidate"))).toBe(0);
  });

  test("a failed first page shows the error and retries once", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("error", "trigger"));
    expect(app.texts()).toContain("The host did not answer.");
    await app.press(part("error", "retry"));
    expect(probeCount(app, probeOf("error", "refresh"))).toBe(1);
  });

  test("a partial list offers a retry and the next page", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("partial", "trigger"));
    expect(app.texts()).toContain(template("pullRequestComparison.partial"));
    await app.press(part("partial", "partial-retry"));
    expect(probeCount(app, probeOf("partial", "refresh"))).toBe(1);
    await app.press(part("partial", "load-more"));
    expect(probeCount(app, probeOf("partial", "load-more"))).toBe(1);
  });

  test("on a phone the picker opens in a sheet", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("mobile", "trigger"));
    expect(app.shows(part("mobile", "sheet"))).toBe(true);
    expect(app.texts()).toContain("#12 Speed up the diff view");
  });

  test("Escape closes the picker without picking", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("base", "trigger"));
    expect(app.shows(row("base", 12))).toBe(true);
    await app.keyboard.press("escape");
    expect(app.count(row("base", 12))).toBe(0);
    expect(probeCount(app, probeOf("base", "select:12"))).toBe(0);
  });

  test("a finger held on the trigger shows its hint", async () => {
    const app = await openUnit("pull-request-comparison-selector", { platform: "ios", clock: {} }, { state: "base" });
    await app.dragAndHold(part("base", "trigger"), { x: 0 }, { hold: 650 });
    expect(app.shows(part("base", "tooltip"))).toBe(true);
  });

  test("the filter offers the repositories, authors and labels the caller passes", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("network", "trigger"));
    expect(app.texts()).toContain("#7 Translate the review notes");
    await app.press(part("network", "filter"));
    const texts = app.texts();
    expect(texts).toContain(template("session.githubPrPicker.filter.group.repository"));
    expect(texts).toContain("fork/project");
    expect(texts).toContain(template("session.githubPrPicker.filter.group.author"));
    expect(texts).toContain("nebula");
    expect(texts).toContain(template("references.picker.filter.group.labels"));
  });

  test("a single repository and author add no narrowing groups", async () => {
    const app = await openUnit("pull-request-comparison-selector");
    await app.press(part("base", "trigger"));
    await app.press(part("base", "filter"));
    expect(app.texts()).not.toContain(template("session.githubPrPicker.filter.group.repository"));
    expect(app.texts()).not.toContain(template("session.githubPrPicker.filter.group.author"));
  });
});
