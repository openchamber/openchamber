import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const MODEL = "id:composer-model-model-trigger";
const PICKER = "id:composer-model-model-picker";
const FAVORITES = `${PICKER}-header-favorites`;
const RECENT = `${PICKER}-header-recent`;
const OPENAI = `${PICKER}-header-provider-openai`;
const RUN_SEVERAL = `${PICKER}-leading-action`;
const ADD_PROVIDER = `${PICKER}-search-action`;
const STRIP = "id:parallel-composer";

const ui = (app: App) => app.accessibility("id:probe-ui")?.name;

const openPicker = async () => {
  const app = await open("./composer-model-picker-app.tsx", { platform: "macos", width: 1280, height: 900 });
  await app.waitFor(MODEL);
  await app.press(MODEL);
  await app.waitFor(RUN_SEVERAL);
  return app;
};

describe("the composer's model picker", () => {
  test("lists Run on several models, favorites, recents, then the providers, as React's", async () => {
    const app = await openPicker();
    const tops = [RUN_SEVERAL, FAVORITES, RECENT, OPENAI].map((id) => app.layout(id)?.y ?? Number.NaN);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(app.count(`${PICKER}-row-recent-anthropic-claude-opus-5-5`)).toBe(1);
    expect(app.texts()).toContain(t("chat.modelControls.keyboardHintSwitchAgent", { shortcut: "Tab" }));
  });

  test("Add new provider closes the picker and opens Settings on connecting a provider", async () => {
    const app = await openPicker();
    expect(app.accessibility(ADD_PROVIDER)?.name).toBe(t("chat.modelControls.addNewProvider"));
    await app.press(ADD_PROVIDER);
    await app.waitUntil(() => ui(app) === "providers:true:true:false");
  });

  test("Run on several models turns the draft into a parallel run, and its exit turns it back", async () => {
    const app = await openPicker();
    await app.press(RUN_SEVERAL);
    await app.waitFor(STRIP);
    await app.waitUntil(() => app.count(RUN_SEVERAL) === 0);
    expect(app.count(MODEL)).toBe(0);
    expect(app.count(`${STRIP}-model-0`)).toBe(1);
    await app.press(`${STRIP}-exit`);
    await app.waitFor(MODEL);
    expect(app.count(STRIP)).toBe(0);
  });
});
