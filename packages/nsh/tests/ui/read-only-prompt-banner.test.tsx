import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

import { readOnlyPromptBannerStates } from "../../src/ui/read-only-prompt-banner.states";
import reactDark from "../../units/read-only-prompt-banner/react.dark.layout.json";
import reactLight from "../../units/read-only-prompt-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "read-only-prompt-banner";
const enabled = `${unit}-enabled`;
const action = `${unit}-action`;
const offline = `${unit}-offline`;
const rtl = `${unit}-rtl`;
const states = readOnlyPromptBannerStates.filter((state) => !state.offline);
const open = (colorScheme?: "light" | "dark") => openUnit(unit, { colorScheme, height: 1200 });

function extraLines(app: App, nodes: readonly { testID: string | null; bounds: { height: number } }[]) {
  const button = nodes.find(({ testID }) => testID === `${rtl}-action`)?.bounds.height ?? Number.NaN;
  const text = app.layout("text:/الشريط الجانبي/")?.height ?? Number.NaN;
  expect({ text, lines: Number.isInteger(text / 20) }).toEqual({ text, lines: true });
  return Math.max(text, button) - button;
}

describe("ReadOnlyPromptBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await open(scheme);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, found: !!expected }).toEqual({ id, found: true });
        expectReactHeightAroundLines(app, react.nodes, id, { inside: id === rtl ? [extraLines(app, react.nodes)] : [] });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await open();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("Stop and the supplied action have button labels and each runs once", async () => {
    const app = await open();
    expect(app.count(`id:${unit}-base-stop`)).toBe(0);
    expect(app.accessibility(`id:${enabled}-stop`)).toMatchObject({ role: "button", name: "Stop generating" });
    expect(app.accessibility(`id:${unit}-unlabeled-stop`)?.role).toBe("button");
    expect(app.accessibility(`id:${unit}-rtl-stop`)).toMatchObject({ role: "button", name: "إيقاف التوليد" });
    expect(app.accessibility(`id:${action}-action`)).toMatchObject({ role: "button", name: "Done" });
    expect(app.accessibility(`id:${unit}-rtl-action`)).toMatchObject({ role: "button", name: "تم" });
    await app.press(`id:${enabled}-stop`);
    expect(probeCount(app, `${enabled}:onStop`)).toBe(1);
    expect(app.count(`id:${enabled}-stop`)).toBe(0);
    await app.press(`id:${action}-action`);
    expect(probeCount(app, `${action}:action`)).toBe(1);
    expect(app.count(`id:${action}-action`)).toBe(0);
  });

  for (const key of ["enter", "space"]) {
    test(`Tab and ${key} activate Stop once`, async () => {
      const app = await open();
      await app.keyboard.press("tab");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, `${enabled}:onStop`)).toBe(1);
      expect(app.count(`id:${enabled}-stop`)).toBe(0);
    });
  }

  test("hover shows the supplied Stop label", async () => {
    const app = await open();
    const tooltip = `id:${enabled}-tooltip`;
    expect(app.shows(tooltip)).toBe(false);
    await app.hover(`id:${enabled}-stop`);
    await app.waitFor(tooltip);
    expect(app.texts()).toContain("Stop generating");
    expect(probeCount(app, `${enabled}:onStop`)).toBe(0);
  });

  test("keyboard focus opens the Stop hint and Escape closes it without activating Stop", async () => {
    const app = await open();
    const tooltip = `id:${enabled}-tooltip`;
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.waitFor(tooltip);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(probeCount(app, `${enabled}:onStop`)).toBe(0);
    expect(app.shows(`id:${enabled}-stop`)).toBe(true);
  });

  test("offline Stop explains why it is disabled and never runs", async () => {
    const app = await open();
    await app.press(`id:${unit}-connection-toggle`);
    const stop = `id:${offline}-stop`;
    expect(app.texts().filter((text) => text === "Reconnect to stop")).toHaveLength(1);
    expect(app.accessibility(stop)).toMatchObject({ role: "button", name: "Stop generating", disabled: true });
    await expect(app.press(stop)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.count(stop)).toBe(1);
    expect(app.count(`id:${unit}-offline-idle-stop`)).toBe(0);
    expect(app.count(`id:${unit}-offline-idle-reconnect`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${offline}:onStop`)).toBe(0);
    expect(app.accessibility(`id:${unit}-connection-toggle`)?.name).toBe("Disconnect");
    expect(app.shows(`id:${enabled}-stop`)).toBe(true);
    expect(app.enabled(`id:${enabled}-stop`)).toBe(true);
  });

  test("the wider composer column applies the configured inset on both edges", async () => {
    const app = await openUnit(unit, { width: 1280, height: 1200 });
    expect(app.layout(`id:${unit}-wider`)?.width).toBe(964);
    expect(app.layout(`id:${unit}-base`)?.width).toBe(720);
  });
});
