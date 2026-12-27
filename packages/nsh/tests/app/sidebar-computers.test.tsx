import { expect, open, test } from "nsh/test";

const start = async (platform?: "macos") => {
  const app = await open("./sidebar-computers-app.tsx", platform ? { platform } : {});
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

test("a project's menu offers to use it on a paired computer and opens the dialog for that project", async () => {
  const app = await start("macos");
  await app.rightClick("text:Alpha");
  await app.waitFor("text:Use on a machine…");
  await app.press("text:Use on a machine…");
  await app.waitFor("text:Use Alpha on a machine");
  expect(app.count("id:work-use-project")).toBe(1);
});

test("a project that already lives on another computer is not offered to be sent, and Copy path gives its path there", async () => {
  const app = await start("macos");
  await app.rightClick("text:Gamma");
  await app.waitFor("text:Copy path");
  expect(app.texts()).not.toContain("Use on a machine…");
  await app.press("text:Copy path");
  await app.waitUntil(() => app.clipboard() === "/srv/gamma");
});

test("without a paired computer the project's menu has no entry for one", async () => {
  const app = await start("macos");
  await app.press("id:unpair");
  await app.waitUntil(() => !app.texts().includes("Gamma"));
  await app.rightClick("text:Alpha");
  await app.waitFor("text:Copy path");
  expect(app.texts()).not.toContain("Use on a machine…");
});
