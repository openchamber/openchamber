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
