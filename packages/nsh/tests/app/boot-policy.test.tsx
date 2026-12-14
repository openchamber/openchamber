import { expect, open, test } from "nsh/test";

test("booting a shell loads the enterprise policy once, as React's App and MobileApp do at startup", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:policy:known:false");
  expect(app.texts()).toContain("policy-requests:1");
});
