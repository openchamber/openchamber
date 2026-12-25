import { expect } from "nsh/test";
import type { App } from "nsh/test";

export async function expectEnterKeepsCaret(app: App, field: string): Promise<void> {
  await app.waitFor(field);
  await app.type(field, "q");
  await app.keyboard.press("enter");
  const before = app.value(field) ?? "";
  await app.keyboard.press("z");
  expect(app.value(field)).toBe(`${before}z`);
}
