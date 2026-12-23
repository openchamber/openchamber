import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { toolRowBodyError, toolRowBodyStates } from "../../src/ui/tool-row-body.states";
import interactions from "../../units/tool-row-body/interactions.json";
import reactDark from "../../units/tool-row-body/react.dark.layout.json";
import reactLight from "../../units/tool-row-body/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "tool-row-body";
const RETRY = "إعادة المحاولة";
const LOADING = "جارٍ تحميل النتيجة…";
const FAILED = "تعذّر تحميل النتيجة.";
const reference = { light: reactLight, dark: reactDark };

describe("ToolRowBody", () => {
  for (const scheme of ["light", "dark"] as const) {
    const react = reference[scheme];
    test(`matches the reference heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor(`id:${UNIT}-rtl-retry`);
      for (const { id, completion } of toolRowBodyStates) {
        const ids = [`${id}-frame`, id, `${id}-strip`, `${id}-stroke`];
        if (completion === "failed") ids.push(`${id}-retry`);
        if (completion === "loading-progress") ids.push(`${id}-progress`);
        for (const testID of ids) {
          const node = react.nodes.find((candidate: { testID: string | null }) => candidate.testID === testID);
          expect(node?.testID).toBe(testID);
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: node?.background,
          });
        }
      }
      const expectedText = react.nodes.map((node: { text: string | null }) => node.text ?? "").join("");
      expect(expectedText).toContain(RETRY);
      expect(app.texts().join("")).toBe(expectedText);
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openUnit(UNIT, { colorScheme: scheme, platform: "linux" }, { case: from });
        await app.waitFor(`id:${from}`);
        const retry = `id:${from}-retry`;
        const retryColor = () => app.spanStyle(`${retry} >> text:${RETRY}`).color;
        const button = react.nodes.find((node: { testID: string | null }) => node.testID === `${from}-retry`);
        if (button) {
          expect(app.accessibility(retry)).toMatchObject({ role: "button", name: RETRY });
          expect(app.accessibility(retry)?.disabled).not.toBe(true);
          expect(retryColor()).toBe(button.color);
        }
        expect(app.accessibility(`id:${from}-strip`)).toBeNull();

        for (const step of steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("hover" in step && step.hover) {
            await app.hover(`id:${step.hover}`);
            await app.waitUntil(() => retryColor() === button?.states?.hover?.color);
          }
          if ("key" in step && step.key) {
            await app.keyboard.press(step.key === " " ? "space" : step.key.toLowerCase());
            if (step.key === "Tab") await app.waitUntil(() => retryColor() === button?.states?.hover?.color);
          }
          if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }

        const toggled = steps.some((step) => "press" in step && step.press === `${from}-strip`);
        const retried = steps.some((step) => "waitFor" in step && step.waitFor === `${from}-progress`);
        expect(probeCount(app, `${from}:toggle`)).toBe(Number(toggled));
        expect(probeCount(app, `${from}:retry`)).toBe(Number(retried));
        expect(app.shows(`id:${from}`)).toBe(!toggled);
        if (retried) {
          expect(app.texts()).toEqual([LOADING]);
          expect(app.accessibility(retry)).toBeNull();
        }
      });
    }
  }

  test("shows expanded content, an empty body, and an error from the tool itself", async () => {
    const whole = await openUnit(UNIT, {}, { case: `${UNIT}-whole` });
    await whole.waitFor(`id:${UNIT}-whole`);
    expect(whole.texts()).toEqual(["بانتظار الرد…"]);
    const empty = await openUnit(UNIT, {}, { case: `${UNIT}-whole-empty` });
    await empty.waitFor(`id:${UNIT}-whole-empty`);
    expect(empty.texts()).toEqual([]);
    const error = await openUnit(UNIT, {}, { case: `${UNIT}-whole-error` });
    await error.waitFor(`id:${UNIT}-whole-error`);
    expect(error.texts()).toEqual(["خطأ:", toolRowBodyError]);
  });

  test("loading has no Retry button or keyboard action, even when progress is visible", async () => {
    for (const [suffix, texts] of [["loading-quiet", []], ["loading-progress", [LOADING]]] as const) {
      const id = `${UNIT}-${suffix}`;
      const app = await openUnit(UNIT, {}, { case: id });
      await app.waitFor(`id:${id}`);
      expect(app.texts()).toEqual([...texts]);
      expect(app.count(`id:${id}-retry`)).toBe(0);
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      expect(probeCount(app, `${id}:retry`)).toBe(0);
      expect(probeCount(app, `${id}:toggle`)).toBe(0);
    }
  });

  test("the translated retry action follows the error text in RTL reading order", async () => {
    const id = `${UNIT}-rtl`;
    const app = await openUnit(UNIT, {}, { case: id });
    await app.waitFor(`id:${id}-retry`);
    expect(app.layout(`id:${id}-retry`)!.x).toBeLessThan(app.layout(`text:${FAILED}`)!.x);
  });
});
