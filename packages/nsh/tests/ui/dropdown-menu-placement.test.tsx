import { expect, open, test } from "nsh/test";

// The item sits 4 inside its popup.
for (const [id, x, edge] of [
  ["end-near-left", 60, "the trigger's start, as it has no room at the end"],
  ["end-with-room", 150, "the trigger's end"],
  ["start-near-right", 440, "the trigger's end, as it has no room at the start"],
] as const) {
  test(`${id}: the menu lines up with ${edge}`, async () => {
    const app = await open("./dropdown-menu-placement-app.tsx", { platform: "macos", width: 800, height: 600 });
    await app.press(`id:${id}`);
    await app.waitFor(`id:${id}-item`);
    await app.waitUntil(() => Math.round(app.layout(`id:${id}-item`)?.x ?? -1) === x + 4);
    expect(Math.round(app.layout(`id:${id}-item`)?.x ?? -1)).toBe(x + 4);
  });
}

// Triggers 28 wide, pressed in the middle, or asked from the keyboard: 8 in from their start.
for (const [id, stop, pointer, keyboard, edge] of [
  ["context-with-room", 4, 216, 210, "starts past the point it was asked at"],
  ["context-near-right", 5, 472, 466, "ends before the point it was asked at, as it has no room past it"],
] as const) {
  for (const [way, x] of [["right click", pointer], ["Shift+F10", keyboard]] as const) {
    test(`${id}, ${way}: the menu ${edge}`, async () => {
      const app = await open("./dropdown-menu-placement-app.tsx", { platform: "macos", width: 800, height: 600 });
      if (way === "right click") await app.rightClick(`id:${id}`);
      else {
        for (let i = 0; i < stop; i += 1) await app.keyboard.press("tab");
        await app.keyboard.press("shift+f10");
      }
      await app.waitFor(`id:${id}-item`);
      await app.waitUntil(() => Math.round(app.layout(`id:${id}-item`)?.x ?? -1) === x + 4);
      expect(Math.round(app.layout(`id:${id}-item`)?.x ?? -1)).toBe(x + 4);
    });
  }
}
