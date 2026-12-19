import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./session-row-rename-outside-app.tsx", { platform: "macos", width: 800, height: 600 });
  await app.waitFor("id:row-input");
  await app.clear("id:row-input");
  await app.type("id:row-input", "Typed over");
  return app;
};
const ended = async (press: string) => {
  const app = await start();
  await app.press(press);
  await app.waitUntil(() => app.count("id:row-input") === 0);
  await app.wait(100);
  return app.texts().find((text) => text.startsWith("calls "));
};

test("a press outside the rename field saves the typed title once, as React does", async () => {
  expect(await ended("id:outside")).toBe("calls save:Typed over;");
});

test("the field's own check saves once and its cross only cancels", async () => {
  expect(await ended("id:row-save")).toBe("calls save:Typed over;");
  expect(await ended("id:row-cancel")).toBe("calls cancel;");
});
