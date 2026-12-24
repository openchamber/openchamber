import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { generatedJsonResultCardFailedCopyText, generatedJsonResultCardStates } from "../../src/ui/generated-json-result-card.states";
import interactions from "../../units/generated-json-result-card/interactions.json";
import reactDark from "../../units/generated-json-result-card/react.dark.layout.json";
import reactLight from "../../units/generated-json-result-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "generated-json-result-card";
const commit = `${unit}-commit`;
const commitCopy = "Fix JSON preview\n- Keep line breaks\n- Preserve indentation";
const requestBody = "Checklist:\n  Keep spaces\n\nShip after review.";

async function openCard(options: Parameters<typeof openUnit>[1] = {}) {
  const app = await openUnit(unit, options);
  await app.waitFor(`id:${commit}`);
  return app;
}

function expectCopy(app: App, id: string, text: string, count = 1) {
  expect(probeCount(app, `copy:${id}`)).toBe(count);
  expect(probeCount(app, `payload:${id}:${JSON.stringify(text)}`)).toBe(count);
}

async function pressCopy(app: App, id: string) {
  await app.hover(`id:${id}`);
  await app.press(`id:${id}-copy`);
}

describe("GeneratedJsonResultCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn at React's height and fill, ${scheme}`, async () => {
      const app = await openCard({ colorScheme: scheme });
      for (const { id } of generatedJsonResultCardStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({
          id,
          count: app.count(`id:${id}`),
          height: app.layout(`id:${id}`)?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, count: 1, height: expected.bounds.height, fill: expected.background });
      }

      const texts = app.texts();
      const referenceTexts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(referenceTexts.length).toBeGreaterThan(0);
      for (const node of referenceTexts) {
        const text = node.text;
        if (node.testID.endsWith("-label")) {
          expect(texts.map((value) => value.toUpperCase())).toContain(text.toUpperCase());
        } else {
          expect(texts).toContain(text);
        }
      }
    });
  }

  test("draws the configured terms and only the populated sections", async () => {
    const app = await openCard();
    expect(app.texts()).toContain("Pull request generado");
    expect(app.texts()).toContain("Merge request generado");
    expect(app.texts()).toContain("Cambio generado");
    expect(app.texts()).toContain(requestBody);
    expect(app.count(`id:${unit}-copy-failure-highlight-0`)).toBe(0);
    expect(app.count(`id:${unit}-merge-request-request-title`)).toBe(1);
    expect(app.count(`id:${unit}-merge-request-request-body`)).toBe(0);
    expect(app.count(`id:${unit}-change-request-title`)).toBe(0);
    expect(app.count(`id:${unit}-change-request-body`)).toBe(1);
    expect(app.count(`id:${unit}-empty-request-title`)).toBe(0);
    expect(app.count(`id:${unit}-empty-request-body`)).toBe(0);
  });

  test("each card has one enabled copy button with the localized accessible name", async () => {
    const app = await openCard();
    for (const { id } of generatedJsonResultCardStates) {
      expect(app.count(`id:${id}-copy`)).toBe(1);
      const copyButton = app.accessibility(`id:${id}-copy`);
      expect(copyButton?.role).toBe("button");
      expect(copyButton?.name).toBe("Copiar");
      expect(app.enabled(`id:${id}-copy`)).toBe(true);
    }
  });

  test("the narrow card keeps its frame and the RTL card puts the copy button at the inline end", async () => {
    const app = await openCard();
    const x = (id: string) => app.layout(`id:${id}`)?.x ?? Number.NaN;
    expect(app.layout(`id:${unit}-narrow`)?.width).toBe(250);
    expect(x(`${commit}-copy`)).toBeGreaterThan(x(`${commit}-heading`));
    expect(x(`${unit}-rtl-copy`)).toBeLessThan(x(`${unit}-rtl-heading`));
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openCard({ clock: {} });
      const tooltip = `id:${interaction.from}-tooltip`;
      const button = `id:${interaction.from}-copy`;
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case `${unit}-copy-hover`:
        case `${unit}-copy-focus`:
          expect(app.shows(tooltip)).toBe(true);
          expect(app.texts()).toContain("Copiar");
          expect(probeCount(app, `copy:${interaction.from}`)).toBe(0);
          break;
        case `${unit}-copy-hover-leave`:
        case `${unit}-copy-focus-escape`:
        case `${unit}-copy-focus-next`:
        case `${unit}-copy-hover-focus-next`:
          await app.waitFor(tooltip, { state: "gone" });
          expect(probeCount(app, `copy:${interaction.from}`)).toBe(0);
          break;
        case `${unit}-clipboard-denied`:
          expectCopy(app, interaction.from, generatedJsonResultCardFailedCopyText);
          expect(app.accessibility(button)?.name).toBe("Copiar");
          expect(app.enabled(button)).toBe(true);
          expect(app.clipboard()).toBeNull();
          break;
        default:
          expectCopy(app, interaction.from, commitCopy);
          expect(app.clipboard()).toBe(commitCopy);
          expect(app.accessibility(button)?.name).toBe(
            interaction.id === `${unit}-copy-reset` ? "Copiar" : "Copiado",
          );
          if (interaction.id === `${unit}-copy-success`) await app.waitFor(tooltip, { state: "gone" });
          if (interaction.id === `${unit}-copy-enter` || interaction.id === `${unit}-copy-space`) {
            expect(app.shows(tooltip)).toBe(true);
            expect(app.texts()).toContain("Copiado");
          }
      }
    });
  }

  test("copies the request fields, skips missing fields, and uses raw JSON when both are empty", async () => {
    const app = await openCard({ clock: {} });
    const requests = [
      [`${unit}-pull-request`, `Preview generated updates\n\n${requestBody}`],
      [`${unit}-merge-request`, "Show branch details"],
      [`${unit}-change`, "Sync the project after approval."],
      [`${unit}-empty`, '{"title":"","body":""}'],
    ] as const;
    for (const [id, text] of requests) {
      await pressCopy(app, id);
      await app.waitFor(`id:${id}-copied`);
      expectCopy(app, id, text);
      expect(app.clipboard()).toBe(text);
    }
  });

  test("a second successful activation restarts the two-second feedback timer", async () => {
    const app = await openCard({ clock: {} });
    await pressCopy(app, commit);
    await app.waitFor(`id:${commit}-copied`);
    await app.clock?.runFor(1100);
    await pressCopy(app, commit);
    await app.clock?.runFor(1000);
    expect(app.accessibility(`id:${commit}-copy`)?.name).toBe("Copiado");
    await app.waitFor(`id:${commit}-copy-icon`);
    expect(app.accessibility(`id:${commit}-copy`)?.name).toBe("Copiar");
    expectCopy(app, commit, commitCopy, 2);
  });

  test("a mouse hover takes time and a keyboard focus shows the tooltip immediately", async () => {
    const app = await openCard({ clock: {} });
    await app.hover(`id:${commit}`);
    expect(app.viewStyle(`id:${commit}-copy`)?.opacity).toBe(1);
    await app.hover(`id:${commit}-copy`);
    await app.clock?.runFor(150);
    expect(app.shows(`id:${commit}-tooltip`)).toBe(false);
    await app.hover(`id:${commit}-subject`);
    await app.clock?.runFor(300);
    expect(app.shows(`id:${commit}-tooltip`)).toBe(false);
    await app.keyboard.press("tab");
    await app.waitFor(`id:${commit}-tooltip`, { timeout: 200 });
    await app.keyboard.press("tab");
    await app.waitFor(`id:${unit}-copy-failure-tooltip`, { timeout: 200 });
    await app.waitFor(`id:${commit}-tooltip`, { state: "gone", timeout: 200 });
  });

  test("the copy button is visible and works by touch without showing a tooltip", async () => {
    const app = await openCard({ platform: "ios", width: 390, height: 844, clock: {} });
    expect(app.viewStyle(`id:${commit}-copy`)?.opacity).toBe(1);
    await app.press(`id:${commit}-copy`);
    await app.waitFor(`id:${commit}-copied`);
    expectCopy(app, commit, commitCopy);
    expect(app.shows(`id:${commit}-tooltip`)).toBe(false);
  });
});
