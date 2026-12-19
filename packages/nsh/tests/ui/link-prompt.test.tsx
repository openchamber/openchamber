import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { linkPromptStates } from "../../src/ui/link-prompt.states";
import interactions from "../../units/link-prompt/interactions.json";
import reactDark from "../../units/link-prompt/react.dark.layout.json";
import reactLight from "../../units/link-prompt/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const expectedAction = new Map([
  ["link-prompt-base", "Додати цей пристрій"],
  ["link-prompt-busy", "Додати цей пристрій"],
  ["link-prompt-narrow", "Додати цей пристрій"],
  ["link-prompt-shown", "Підтвердити"],
  ["link-prompt-unnamed-busy", "Підтвердити"],
  ["link-prompt-rtl", "Підтвердити"],
]);

describe("LinkPrompt", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("link-prompt", { colorScheme: scheme });
      await app.waitFor("id:link-prompt-rtl-confirm");
      for (const { id } of linkPromptStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected?.testID).toBe(id);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's translated text", async () => {
    const app = await openUnit("link-prompt");
    await app.waitFor("id:link-prompt-rtl-confirm");
    const texts = app.texts();
    const nodes: ReferenceNode[] = reactLight.nodes;
    for (const node of nodes) {
      if (node.text && node.testID !== "link-prompt-loading-status") expect(texts).toContain(node.text);
    }
    expect(texts.join("")).toContain("\u00a0...");
  });

  test("checks only matching requests and displays the check outcome", async () => {
    const app = await openUnit("link-prompt");
    await app.waitFor("id:link-prompt-rtl-confirm");
    await app.waitUntil(() => probeCount(app, "link-prompt-rtl:checkCode:request:123456") === 1);
    for (const { id, outcome } of linkPromptStates) {
      expect(probeCount(app, `${id}:checkCode:request:123456`)).toBe(outcome ? 1 : 0);
    }
    for (const id of ["loading", "wrong", "failed"]) {
      expect(app.count(`id:link-prompt-${id}-status`)).toBe(1);
      expect(app.count(`id:link-prompt-${id}-confirm`)).toBe(0);
    }
    expect(app.texts()).toContain("Підтверджуйте, лише якщо ThinkPad теж показує 987 654.");
    expect(app.texts()).toContain("Це посилання не для цього запиту.");
    expect(app.texts()).toContain("Не вдалося зв'язатися із сервісом акаунтів. Спробуйте ще раз.");
    expect(app.texts()).toContain("Цей код належить іншому акаунту");
    expect(app.texts()).toContain("Цей запит уже не чекає");
    expect(app.texts()).toContain("Додати Новий пристрій до акаунта?");
  });

  test("controls are named buttons, and busy buttons ignore presses", async () => {
    const app = await openUnit("link-prompt");
    await app.waitFor("id:link-prompt-rtl-confirm");
    for (const { id, props } of linkPromptStates) {
      const controls = [["cancel", "Скасувати"], ["confirm", expectedAction.get(id)]] as const;
      for (const [control, name] of controls) {
        const selector = `id:${id}-${control}`;
        if (!name) {
          expect(app.count(selector)).toBe(0);
          continue;
        }
        const node = app.accessibility(selector);
        expect({ role: node?.role, name: node?.name, disabled: node?.disabled === true }).toEqual({
          role: "button", name, disabled: props.busy,
        });
        if (props.busy) {
          await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${id}:cancel`)).toBe(0);
          expect(probeCount(app, `${id}:confirm:current`)).toBe(0);
          expect(app.count(`id:${id}`)).toBe(1);
        }
      }
    }
  });

  test("a supplied result for a previous link cannot enable approval", async () => {
    const app = await openUnit("link-prompt", {}, { staleCheck: "true" });
    await app.waitFor("id:link-prompt-shown-cancel");
    expect(app.count("id:link-prompt-shown-confirm")).toBe(0);
    expect(app.count("id:link-prompt-shown-status")).toBe(0);
    expect(probeCount(app, "link-prompt-shown:checkCode:request:123456")).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("link-prompt");
      for (const step of steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      const hovered = steps.some((step) => "hover" in step && step.hover);
      const cancelled = id.endsWith("-cancel") && !hovered;
      expect(app.count(`id:${from}`)).toBe(hovered ? 1 : 0);
      expect(probeCount(app, `${from}:cancel`)).toBe(cancelled ? 1 : 0);
      expect(probeCount(app, `${from}:confirm:current`)).toBe(hovered || cancelled ? 0 : 1);
      expect(probeCount(app, `${from}:confirm:unexpected`)).toBe(0);
    });
  }
});
