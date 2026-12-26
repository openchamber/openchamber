import { expect, open, test } from "nsh/test";

test("a phone shows Git's failure as one paragraph in the size of its other text", async () => {
  const app = await open("./git-operation-error-app.tsx", { platform: "ios", width: 390, height: 844 });
  expect(app.texts()).toContain("! [rejected] main (non-fast-forward)");
  expect(app.layout("id:git-settled-0-status")?.height).toBe(23);
});
