import { expect, open, test } from "nsh/test";

import { FETCH_PATHS_KEY } from "./git-fetch-paths-keys";

test("the review scope ignores a newly allocated but identical set of shown paths, and fetches again for a different one", async () => {
  const app = await open("./git-fetch-paths-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage()[FETCH_PATHS_KEY] === "1");
  for (let round = 0; round < 3; round += 1) await app.press("id:same");
  await app.press("id:other");
  await app.waitUntil(() => app.accessibility("id:paths")?.name === "src/b.ts");
  expect(app.storage()[FETCH_PATHS_KEY]).toBe("2");
});
