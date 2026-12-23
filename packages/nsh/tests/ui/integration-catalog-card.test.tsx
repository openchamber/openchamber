import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { integrationCatalogCardStates } from "../../src/ui/integration-catalog-card.states";
import interactions from "../../units/integration-catalog-card/interactions.json";
import reactDark from "../../units/integration-catalog-card/react.dark.layout.json";
import reactLight from "../../units/integration-catalog-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

const UNIT = "integration-catalog-card";
const BASE = `${UNIT}-base`;
const OPEN = `${UNIT}-open`;

describe("IntegrationCatalogCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor(`id:${BASE}-description`);
      for (const { id } of integrationCatalogCardStates) {
        for (const testID of [id, `${id}-trigger`, `${id}-status`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect(expected).toBeDefined();
          expect(app.count(`id:${testID}`)).toBe(1);
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: expected?.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: expected?.background,
          });
        }
      }
    });

    test(`the trigger takes React's hover fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await expectHoverFill(app, react, `${BASE}-trigger`);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor(`id:${BASE}-description`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the header describes its content and expansion; narrow cards can keep their description", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor(`id:${BASE}-description`);
    expect(app.shows(`id:${UNIT}-narrow-description`)).toBe(false);
    expect(app.shows(`id:${UNIT}-narrow-with-description-description`)).toBe(true);
    expect(app.shows(`id:${UNIT}-empty-description`)).toBe(true);
    expect(app.shows(`id:${BASE}-panel`)).toBe(false);
    expect(app.accessibility(`id:${BASE}-trigger`)).toMatchObject({
      role: "button",
      name: "GitHub Connect a GitHub account for pull requests and issues. Not connected",
      expanded: false,
    });
    expect(app.accessibility(`id:${UNIT}-narrow-trigger`)).toMatchObject({
      role: "button", name: "GitHub Not connected", expanded: false,
    });
    expect(app.accessibility(`id:${UNIT}-narrow-with-description-trigger`)).toMatchObject({
      role: "button", name: "GitHub Connect a GitHub account for pull requests and issues. Beta Connected", expanded: false,
    });
    expect(app.accessibility(`id:${OPEN}-trigger`)).toMatchObject({ role: "button", expanded: true });
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(UNIT, { clock: {} });
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const id = interaction.from;
      const opens = interaction.steps.some((step) => "waitFor" in step && step.waitFor);
      const closes = id === OPEN;
      if (closes) await app.waitFor(`id:${id}-panel`, { state: "gone" });
      expect(app.accessibility(`id:${id}-trigger`)?.expanded).toBe(opens);
      expect(probeCount(app, `${id}:open`)).toBe(Number(opens));
      expect(probeCount(app, `${id}:close`)).toBe(Number(closes));
      if (interaction.id === `${UNIT}-connected`) {
        expect(probeCount(app, `${id}:connect`)).toBe(1);
        expect(app.accessibility(`id:${id}-trigger`)?.name).toBe("GitHub Connect a GitHub account for pull requests and issues. Connected");
      }
    });
  }

  test("an enabled panel action runs once, a disabled action does nothing, and neither toggles the card", async () => {
    const app = await openUnit(UNIT, { reducedMotion: true });
    expect(app.accessibility(`id:${OPEN}-action`)).toMatchObject({ role: "button", name: "Connect", disabled: true });
    await expect(app.press(`id:${OPEN}-action`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${OPEN}:connect`)).toBe(0);
    expect(probeCount(app, `${OPEN}:close`)).toBe(0);

    await app.press(`id:${BASE}-trigger`);
    expect(app.accessibility(`id:${BASE}-action`)).toMatchObject({ role: "button", name: "Connect", disabled: false });
    await app.press(`id:${BASE}-action`);
    expect(probeCount(app, `${BASE}:connect`)).toBe(1);
    expect(probeCount(app, `${BASE}:open`)).toBe(1);
    expect(probeCount(app, `${BASE}:close`)).toBe(0);
    expect(app.accessibility(`id:${BASE}-trigger`)?.expanded).toBe(true);
  });
});
