import { expect, open, test } from "nsh/test";

const start = () => open("./button-props-app.tsx", { platform: "web", width: 400, height: 300 });

test("a button works again when its owner no longer sets disabled", async () => {
  const app = await start();
  await app.press("id:block");
  expect(app.enabled("id:target")).toBe(false);
  await app.press("id:block");
  expect(app.enabled("id:target")).toBe(true);
  await app.press("id:target");
  expect(app.texts()).toContain("own 1 parent 0");
});

test("a button goes back to its label when its owner takes the name away", async () => {
  const app = await start();
  expect(app.accessibility("id:target")?.name).toBe("First");
  await app.press("id:rename");
  expect(app.accessibility("id:target")?.name).toBe("Target");
});

test("a press goes to the parent while the button's owner does not listen", async () => {
  const app = await start();
  await app.press("id:target");
  expect(app.texts()).toContain("own 1 parent 0");
  await app.press("id:deafen");
  await app.press("id:target");
  expect(app.texts()).toContain("own 1 parent 1");
  await app.press("id:deafen");
  await app.press("id:target");
  expect(app.texts()).toContain("own 2 parent 1");
});

test("a button's only child changes with the state it reads", async () => {
  const app = await start();
  expect(app.texts()).toContain("Before");
  await app.press("id:swap");
  expect(app.texts()).toContain("After");
  expect(app.texts()).not.toContain("Before");
});
