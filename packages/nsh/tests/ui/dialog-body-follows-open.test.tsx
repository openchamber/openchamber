import { expect, open, test } from "nsh/test";

test("a dialog body chosen by its open state shows when the dialog opens after mounting closed", async () => {
  const app = await open("./dialog-body-follows-open-app.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitUntil(() => app.storage().opened === "yes");
  for (const id of ["provider-body", "dialog-body", "panel-body", "surface-body"]) await app.waitFor(`id:${id}`);
  expect(["provider-body", "dialog-body", "panel-body", "surface-body"].every((id) => app.shows(`id:${id}`))).toBe(true);
});
