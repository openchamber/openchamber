import { expect, open, test } from "nsh/test";

import { FLUSH_KEY } from "./flush-sync-keys";

test("flushSync renders a useHook host before it returns, and an update outside it waits for its microtask", async () => {
  const app = await open("./flush-sync-app.tsx", { platform: "macos" });
  await app.press("id:bump");
  expect(JSON.parse(app.storage()[FLUSH_KEY] ?? "[]")).toEqual([1, 1]);
  await app.waitUntil(() => app.accessibility("id:count")?.name === "2");
});
