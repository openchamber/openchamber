import { expect, open, test } from "nsh/test";

test("the first mounted consumer reads the connected server from the shared runtime", async () => {
  const app = await open("./connected-runtime-app.tsx");
  expect(app.count("id:runtime-at-mount")).toBe(0);
  await app.press("id:open-connection");
  await app.waitFor("id:runtime-at-mount");
  expect(app.texts()).toContain("https://runtime.example.test https://runtime.example.test");
});
