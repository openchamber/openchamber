import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openSubtaskButtonStates } from "../../src/ui/open-subtask-button.states";
import interactions from "../../units/open-subtask-button/interactions.json";
import reactDark from "../../units/open-subtask-button/react.dark.layout.json";
import reactLight from "../../units/open-subtask-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const label = (agentLabel = "Subagent") => `Ouvrir la sous-tâche ${agentLabel}`;
const base = "open-subtask-button-base";

async function waitForFrench(app: App) {
  await app.waitUntil(() => app.accessibility(`id:${base}`)?.name === label("Explore"));
}

describe("OpenSubtaskButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("open-subtask-button", { colorScheme: scheme });
      for (const { id } of openSubtaskButtonStates) {
        for (const testID of [id, `${id}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect(expected).toBeDefined();
          expectReactBox({ id: expected?.testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: expected?.testID, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts and gives each enabled icon button its translated name", async () => {
    const app = await openUnit("open-subtask-button");
    await waitForFrench(app);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id, agentLabel } of openSubtaskButtonStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "button", name: label(agentLabel), disabled: false, children: [],
      });
    }
  });

  test("the tooltip waits for a mouse hover and cancels the wait when the mouse leaves", async () => {
    const app = await openUnit("open-subtask-button", { clock: {} });
    await waitForFrench(app);
    await app.hover(`id:${base}`);
    await app.clock?.runFor(200);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    await app.hover("id:open-subtask-button-base-frame");
    await app.clock?.runFor(350);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("open-subtask-button", { clock: {} });
      await waitForFrench(app);
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const opened = interaction.steps.some((step) => step.waitFor?.endsWith("-opened"));
      for (const { id, agentLabel, route } of openSubtaskButtonStates) {
        const shouldOpen = opened && id === interaction.from;
        expect(probeCount(app, `open:${id}:${agentLabel ?? "Subagent"}:${route === "mobile"}`)).toBe(shouldOpen ? 1 : 0);
        expect(app.shows(`id:${id}-opened`)).toBe(shouldOpen);
        expect(probeCount(app, `row-press:${id}`)).toBe(0);
        expect(probeCount(app, `row-down:${id}`)).toBe(0);
      }

      const last = interaction.steps.at(-1);
      const visibleTooltip = last?.waitFor?.endsWith("-tooltip") ? last.waitFor : undefined;
      if (visibleTooltip) {
        const target = openSubtaskButtonStates.find(({ id }) => `${id}-tooltip` === visibleTooltip);
        expect(target).toBeDefined();
        expect(app.texts()).toContain(label(target?.agentLabel));
        await app.waitUntil(() => app.viewStyle(`id:${target?.id}`)?.opacity === 1);
      }
      if (interaction.id === "open-subtask-button-escape" || interaction.id === "open-subtask-button-pressed" || interaction.id === "open-subtask-button-keyboard-blur") {
        await app.waitFor(`id:${base}-tooltip`, { state: "gone" });
      }
      if (interaction.id === "open-subtask-button-escape") {
        await app.waitUntil(() => app.viewStyle(`id:${base}`)?.opacity === 1);
      }
    });
  }

  test("a finger held on the icon shows its hint until it lifts and opens nothing, and a tap opens", async () => {
    const app = await openUnit("open-subtask-button", { platform: "ios", width: 430, height: 800, clock: {} });
    const mobile = "open-subtask-button-mobile";
    await waitForFrench(app);
    await app.dragAndHold(`id:${mobile}`, { x: 0 }, { hold: 500 });
    expect(app.shows(`id:${mobile}-tooltip`)).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows(`id:${mobile}-tooltip`)).toBe(true);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.shows(`id:${mobile}-tooltip`)).toBe(false);
    expect(probeCount(app, `open:${mobile}:Build:true`)).toBe(0);
    await app.press(`id:${mobile}`);
    expect(probeCount(app, `open:${mobile}:Build:true`)).toBe(1);
  });

  test("on touch the icon stays in a 36-point lane without growing the row or showing a tooltip", async () => {
    const app = await openUnit("open-subtask-button", { platform: "ios", width: 430, height: 800, clock: {} });
    const mobile = "open-subtask-button-mobile";
    await waitForFrench(app);
    expect(app.layout(`id:${mobile}`)).toMatchObject({ width: 36, height: 16 });
    await app.press(`id:${mobile}`);
    await app.clock?.runFor(350);
    expect(probeCount(app, `open:${mobile}:Build:true`)).toBe(1);
    expect(app.shows(`id:${mobile}-tooltip`)).toBe(false);
  });
});
