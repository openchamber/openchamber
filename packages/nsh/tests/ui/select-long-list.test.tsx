import { expect, open, test } from "nsh/test";

for (const id of ["zone", "fit", "short", "details"]) test(`the ${id} list is as wide as its widest option, whether or not that row is made`, async () => {
  const app = await open("./select-long-list-app.tsx", { platform: "macos", width: 900, height: 500 });
  await app.press(`id:${id}`);
  await app.waitFor("role:listbox");
  await app.waitUntil(() => (app.layout("role:listbox")?.width ?? 0) > 200);
  expect(app.layout("role:listbox")?.width).toBeLessThan(320);
});
