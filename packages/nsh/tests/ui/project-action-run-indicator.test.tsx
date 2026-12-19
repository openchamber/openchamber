import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { projectActionRunIndicatorStates } from "../../src/ui/project-action-run-indicator.states";
import interactions from "../../units/project-action-run-indicator/interactions.json";
import reactDark from "../../units/project-action-run-indicator/react.dark.layout.json";
import reactLight from "../../units/project-action-run-indicator/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "project-action-run-indicator";
const badgeLabel = "vom Agenten";
const badgeDescription = "Vom Agenten gestartet";

describe("ProjectActionRunIndicator", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      expect(react.nodes.some((node: { testID?: string | null }) => node.testID === `${unit}-running-large-badge`)).toBe(true);
      for (const id of projectActionRunIndicatorStates.flatMap(({ id }) => [`${id}-frame`, id, `${id}-badge`])) {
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
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => node.text === badgeLabel)).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the same run loses and regains its badge as the owner's attribution changes", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-attribution-changed` });
    const icon = `id:${unit}-running-large`;
    const badge = `${icon}-badge`;
    const switchSource = `id:${unit}-source`;
    expect(app.accessibility(badge)?.description).toBe(badgeDescription);
    await app.press(switchSource);
    expect(app.count(badge)).toBe(0);
    expect(app.count(icon)).toBe(1);
    await app.press(switchSource);
    expect(app.accessibility(badge)?.description).toBe(badgeDescription);
  });

  test("icons are decorative and only an agent's run has the badge", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    for (const { id, props, startedByAgent } of projectActionRunIndicatorStates) {
      const icon = `id:${id}`;
      const badge = `${icon}-badge`;
      expect(app.count(icon)).toBe(props.run || props.showIdle ? 1 : 0);
      expect(app.accessibility(icon)).toBeNull();
      if (startedByAgent) {
        expect(app.accessibility(badge)).toMatchObject({ name: badgeLabel, description: badgeDescription });
      } else {
        expect(app.count(badge)).toBe(0);
      }
    }
  });

  test("hover shows the localized title and leaving hides it", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.waitFor("id:fixture");
    const title = `text:${badgeDescription}`;
    expect(app.shows(title)).toBe(false);
    const [enter, leave] = interactions[0].steps;
    if (!("hover" in enter) || !("hover" in leave)) throw new Error("Expected a pointer enter and leave");
    await app.hover(`id:${enter.hover}`);
    await app.waitFor(title);
    await app.hover(`id:${leave.hover}`);
    await app.waitFor(title, { state: "gone" });
  });
});
