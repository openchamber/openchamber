import { describe, expect, test } from "nsh/test";

import { registryBannerStates } from "../../src/ui/registry-banner.states";
import interactions from "../../units/registry-banner/interactions.json";
import reactDark from "../../units/registry-banner/react.dark.layout.json";
import reactLight from "../../units/registry-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const updateId = "registry-banner-update";
const action = `id:${updateId}-action`;
const updateCall = `update:${updateId}-entry`;

describe("RegistryBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("registry-banner", { colorScheme: scheme });
      await app.waitFor(action);
      for (const { id, info } of registryBannerStates) {
        const visible = info !== undefined && info.kind !== "path-ok" && info.kind !== "git-ok"
          && (info.kind !== "npm-ok" || (info.hasUpdate && Boolean(info.latestVersion)));
        expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: visible ? 1 : 0 });
      }
      expectHeightsAndFills(app, react, registryBannerStates.flatMap(({ id }) => [id, `${id}-action`]));
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("registry-banner");
    await app.waitFor(action);
    const texts = app.texts().map((text) => text.trimStart());
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.trimStart());
  });

  test("only available updates have a button named for the target version", async () => {
    const app = await openUnit("registry-banner");
    await app.waitFor(action);
    for (const { id, info } of registryBannerStates) {
      const selector = `id:${id}-action`;
      if (info?.kind === "npm-ok" && info.hasUpdate && info.latestVersion) {
        expect(app.accessibility(selector)).toMatchObject({
          role: "button",
          name: `Оновити до ${info.latestVersion}`,
          disabled: false,
        });
      } else {
        expect(app.count(selector)).toBe(0);
      }
    }
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("registry-banner");
      for (const step of steps) {
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("hover" in step && step.hover) await expectHoverFill(app, reactLight, step.hover);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      if (steps.some((step) => "hover" in step && step.hover)) {
        expect(probeCount(app, updateCall)).toBe(0);
        expect(app.enabled(action)).toBe(true);
      } else {
        expect(probeCount(app, updateCall)).toBe(1);
        expect(app.accessibility(action)?.disabled).toBe(true);
        expect(app.viewStyle(action)?.opacity).toBe(0.5);
        await expect(app.press(action)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, updateCall)).toBe(1);
      }
    });
  }

  for (const [result, message] of [
    ["success", "Плагін оновлено до 2.0.0"],
    ["failure", "Не вдалося перевірити реєстр npm"],
  ] as const) {
    test(`an update that reports ${result} shows its toast and enables the button again`, async () => {
      const app = await openUnit("registry-banner", {}, { result });
      await app.waitFor(action);
      await app.press(action);
      await app.waitFor(`text:${message}`);
      expect(app.enabled(action)).toBe(true);
      expect(probeCount(app, updateCall)).toBe(1);
    });
  }
});
