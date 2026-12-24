import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./sidebar-computers-app.tsx");
  await app.waitFor("text:Alpha");
  await app.waitFor("text:Gamma");
  return app;
};
const top = (app: Awaited<ReturnType<typeof start>>, text: string) => app.layout(`text:${text}`)?.y ?? -1;

test("a project that exists only on another computer is listed with that computer's name, and its folder is never read from this disk", async () => {
  const app = await start();
  expect(app.texts()).toContain("Build server");
  expect(top(app, "Gamma")).toBeGreaterThan(top(app, "Alpha"));
  const asked = app.texts().find((text) => text.startsWith("asked:")) ?? "";
  expect(asked).toContain("/work/alpha");
  expect(asked).not.toContain("/nodes/");
  expect(app.texts()).toContain("Gamma task");
});

test("splitting by computer puts each computer's projects under its own heading, named once, and the heading folds them", async () => {
  const app = await start();
  await app.press("id:split");
  await app.waitFor("text:Laptop");
  const order = ["Laptop", "Alpha", "Build server", "Gamma"].map((text) => top(app, text));
  expect([...order].sort((left, right) => left - right)).toEqual(order);
  expect(app.texts().filter((text) => text === "Build server")).toHaveLength(1);
  await app.press("text:Build server");
  await app.waitUntil(() => !app.texts().includes("Gamma"));
  expect(app.texts()).toContain("Alpha");
});

test("hiding other computers takes their projects and sessions out of the list, and showing them brings them back", async () => {
  const app = await start();
  await app.press("id:hide");
  await app.waitUntil(() => !app.texts().includes("Gamma"));
  expect(app.texts()).toContain("Alpha root");
  expect(app.texts()).not.toContain("Gamma task");
  await app.press("id:show");
  await app.waitFor("text:Gamma");
});
