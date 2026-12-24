import { expect, open, test } from "nsh/test";

const RESULTS = [
  "## [Retry policies compared](https://www.example.com/docs/retry)", "", "Fixed waits are simple.", "",
  "## [Backoff guide](https://example.org/backoff)", "", "Double the wait.",
].join("\n");

const openApp = (output: string) => open("./web-search-details-app.tsx", {
  platform: "macos", width: 800, height: 600, host: { params: { output } },
});

test("an opened web search in the chat lists its results as links that open their pages", async () => {
  const app = await openApp(RESULTS);
  expect(app.count("role:link")).toBe(2);
  expect(app.texts()).toContain("Backoff guide");
  expect(app.texts().join("\n")).not.toContain("## [");
  await app.press("id:tool-web-search-result-1");
  expect(app.openedUrls()).toEqual(["https://example.org/backoff"]);
});

test("a web search answer in another form has no links", async () => {
  const app = await openApp("The search service answered with plain words.");
  expect(app.count("role:link")).toBe(0);
});
