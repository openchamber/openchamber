import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  openCodePluginBannerStates,
  pluginConfigError,
  pluginConfigPath,
} from "../../src/ui/open-code-plugin-banner.states";
import interactions from "../../units/open-code-plugin-banner/interactions.json";
import reactDark from "../../units/open-code-plugin-banner/react.dark.layout.json";
import reactLight from "../../units/open-code-plugin-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = "open-code-plugin-banner";
const error = "Не вдалося додати плагін до глобальної конфігурації OpenCode";
const openBanner = async (colorScheme: "light" | "dark" = "light") => {
  const app = await openUnit(prefix, { colorScheme });
  await app.waitFor(`id:${prefix}-base-add`);
  return app;
};

describe("OpenCodePluginBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openBanner(scheme);
      for (const { id, props } of openCodePluginBannerStates) {
        const ids = props.notice?.kind === "offer" ? [id, `${id}-add`] : [id];
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!props.notice) {
            expect(expected).toBeUndefined();
            expect(app.count(`id:${testID}`)).toBe(0);
            continue;
          }
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openBanner();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("offers the action only when applicable and names the extension for assistive technology", async () => {
    const app = await openBanner();
    for (const { id, props } of openCodePluginBannerStates) {
      const selector = `id:${id}-add`;
      if (props.notice?.kind !== "offer") {
        expect(app.count(selector)).toBe(0);
        continue;
      }
      expect(app.accessibility(selector)).toMatchObject({
        role: "button",
        name: `Додати плагін розширення ${props.guest.name} до глобальної конфігурації OpenCode`,
        disabled: props.busy,
      });
    }
    const texts = app.texts();
    expect(texts.some((text) => text.startsWith("Цей OpenCode запустив не OpenChamber"))).toBe(true);
    expect(texts.some((text) => text.startsWith("У вашому середовищі задано OPENCODE_CONFIG"))).toBe(true);
    expect(texts).toContain(`У вашій глобальній конфігурації OpenCode: ${pluginConfigPath}. Керуйте ним на сторінці Плагіни.`);
    expect(texts).toContain("Цей OpenCode працює на іншій машині, тому плагін там завантажити неможливо.");
  });

  test("a busy extension cannot start a config write", async () => {
    const app = await openBanner();
    await expect(app.press(`id:${prefix}-busy-add`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${prefix}-busy:write:teapot-tools`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openBanner();
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        else if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const { from, id } = interaction;
      const selector = `id:${from}-add`;
      const state = openCodePluginBannerStates.find((entry) => entry.id === from);
      const write = `${from}:write:${state?.props.guest.id}`;
      const added = `${from}:added:${pluginConfigPath}`;
      const refresh = `${from}:refresh`;

      if (id.endsWith("-success")) {
        await app.waitUntil(() => probeCount(app, refresh) === 1);
        expect(app.texts()).toContain(`Додано до ${pluginConfigPath}.`);
        expect(app.count(selector)).toBe(0);
        expect(probeCount(app, write)).toBe(1);
        expect(probeCount(app, added)).toBe(1);
      } else {
        expect(probeCount(app, added)).toBe(0);
        expect(probeCount(app, refresh)).toBe(0);
        if (id.endsWith("-hover")) {
          const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${from}-add`);
          expectReactBox({ id: `${from}-add`, hover: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: `${from}-add`, hover: expected?.states?.hover?.background ?? null,
          });
          expect(probeCount(app, write)).toBe(0);
        } else if (id.endsWith("-focus")) {
          expect(probeCount(app, write)).toBe(0);
        } else {
          await app.waitUntil(() => probeCount(app, write) === 1);
          if (id.endsWith("-pending")) {
            expect(app.accessibility(selector)?.disabled).toBe(true);
            await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
            expect(probeCount(app, write)).toBe(1);
          } else {
            const message = state?.response === "invalid-config" ? `${error}: ${pluginConfigError}` : `${error}.`;
            expect(app.texts()).toContain(message);
            expect(app.enabled(selector)).toBe(true);
            await app.press(selector);
            await app.waitUntil(() => probeCount(app, write) === 2);
          }
        }
      }
    });
  }
});
