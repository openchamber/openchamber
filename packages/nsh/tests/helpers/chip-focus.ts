import { expect } from "nsh/test";

import type { openUnit } from "./open-unit";

type App = Awaited<ReturnType<typeof openUnit>>;

type Choice = { from: string; to: string; tabsToTarget: number; tabsBetween?: number };

export async function expectChoiceKeepsFocus(app: App, { from, to, tabsToTarget, tabsBetween = 1 }: Choice) {
  const pressed = (chip: string) => String(app.accessibility(chip)?.pressed);
  const tab = async (key: "tab" | "shift+tab", count: number) => {
    for (let index = 0; index < count; index++) await app.keyboard.press(key);
  };
  await tab("tab", tabsToTarget);
  await app.keyboard.press("space");
  expect([pressed(from), pressed(to)]).toEqual(["false", "true"]);
  await tab("shift+tab", tabsBetween);
  await app.keyboard.press("enter");
  expect([pressed(from), pressed(to)]).toEqual(["true", "false"]);
  await tab("tab", tabsBetween);
  await app.keyboard.press("space");
  expect([pressed(from), pressed(to)]).toEqual(["false", "true"]);
}
