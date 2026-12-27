import { expect, open, test } from "nsh/test";

const MESSAGE = "id:composer-input";
const start = () => open("./panel-focus-app.tsx", { platform: "macos", width: 900, height: 600, clock: {} });

test("a panel opened by key takes the focus from the message", async () => {
  const app = await start();
  await app.type(MESSAGE, "a");
  await app.host.send("open", null);
  await app.clock!.runFor(1000);
  await app.keyboard.press("b");
  expect(app.value(MESSAGE)).toBe("a");
});

test("a field of the panel that asked for the focus keeps it", async () => {
  const app = await start();
  await app.type(MESSAGE, "a");
  await app.host.send("open-with-focus", null);
  await app.clock!.runFor(1000);
  await app.keyboard.press("b");
  expect(app.value("id:inside")).toBe("b");
  expect(app.value(MESSAGE)).toBe("a");
});

for (const event of ["open-with-focus", "open-with-own-focus"]) {
  test(`content keeps the focus on a screen that reports it late: ${event}`, async () => {
    const app = await start();
    await app.type(MESSAGE, "a");
    await app.host.send("late-screen", null);
    await app.host.send(event, null);
    await app.clock!.runFor(1000);
    await app.keyboard.press("b");
    expect(app.value("id:inside")).toBe("b");
    expect(app.value(MESSAGE)).toBe("a");
  });
}

test("a panel opened from a menu takes the focus from the menu's button", async () => {
  const app = await start();
  await app.press("text:Menu");
  await app.clock!.runFor(500);
  await app.press("text:Open panel");
  await app.clock!.runFor(1000);
  await app.keyboard.press("enter");
  await app.clock!.runFor(500);
  expect(app.count("text:Open panel")).toBe(0);
});

test("letters typed in one burst outside the message keep their order", async () => {
  const app = await start();
  await app.type(MESSAGE, "a");
  await app.host.send("open", null);
  await app.clock!.runFor(1000);
  await app.host.send("burst", "zqx");
  await app.clock!.runFor(100);
  expect(app.value(MESSAGE)).toBe("azqx");
  expect(app.texts()).toContain("caret moves 1");
});
