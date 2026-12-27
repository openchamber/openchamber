import { expect, open, test } from "nsh/test";

const firstDrawOf = async (block: boolean) => {
  const app = await open("./page-load-blocks-app.tsx", { platform: "web", width: 400, height: 300, host: { params: { block: String(block) } } });
  await app.press("id:read");
  await app.waitUntil(() => !app.texts().includes("nothing"));
  return app.texts();
};

test("the first block of a page draws as cards at once when its history came before", async () => {
  expect(await firstDrawOf(true)).toContain("cards");
});

test("a history without blocks does not load their renderer", async () => {
  expect(await firstDrawOf(false)).toContain("source");
});
