import { expect, open, test } from "nsh/test";

import { TYPING_KEYS } from "../../src/lib/typing-keys";

test("the keymap takes every typing key in one call, and each types its character", async () => {
  const app = await open("./typing-keys-app.tsx", { platform: "macos", width: 800, height: 200 });
  for (const { combo } of TYPING_KEYS) await app.keyboard.press(combo);
  await app.waitFor(`text:typed:${TYPING_KEYS.map(({ character }) => character).join("")}`);
  expect(new Set(TYPING_KEYS.map(({ combo }) => combo)).size).toBe(TYPING_KEYS.length);
});
