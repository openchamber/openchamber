import { expect, open, test } from "nsh/test";

test("reports the native border box and each drawn corner without repeat notifications", async () => {
  const app = await open("./use-rounded-box-app.tsx");
  const initial = { width: 140, height: 60, topLeft: 4, topRight: 9, bottomRight: 0, bottomLeft: 12 };
  await app.waitUntil(() => app.texts().includes(JSON.stringify(initial)));
  expect(app.texts()).toContain("Observations: 1");
  await app.press("id:grow");
  expect(app.texts()).toContain(JSON.stringify({ ...initial, width: 180 }));
  expect(app.texts()).toContain("Observations: 2");
  await app.press("id:radius");
  expect(app.texts()).toContain(JSON.stringify({ ...initial, width: 180, topRight: 18 }));
  expect(app.texts()).toContain("Observations: 3");
  await app.press("id:repeat");
  expect(app.texts()).toContain("Observations: 3");
});

test("unsubscribing stops imperative updates while the layout hook still reports changes", async () => {
  const app = await open("./use-rounded-box-app.tsx");
  await app.waitUntil(() => app.texts().includes("Observations: 1"));
  await app.press("id:stop");
  await app.press("id:grow");
  expect(app.texts()).toContain("Observations: 1");
  expect(app.texts()).toContain('{"width":180,"height":60,"topLeft":4,"topRight":9,"bottomRight":0,"bottomLeft":12}');
});
