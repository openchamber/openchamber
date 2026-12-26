import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

import { FILE, REQUESTS_KEY } from "./find-in-files-keys";

const FIELD = "label:Search in files...";
const requests = (app: App) => z.array(z.string()).parse(JSON.parse(app.storage()[REQUESTS_KEY] ?? "[]"));

async function openSearch() {
  const app = await open("./find-in-files-app.tsx", { platform: "macos", width: 900, height: 700 });
  await app.waitFor("id:target");
  expect(app.count("id:search-popup")).toBe(0);
  await app.keyboard.press("mod+k");
  await app.keyboard.press("f");
  await app.waitFor("id:search-popup");
  return app;
}

test("mod+k f searches the contents of the project's files and Enter opens the match at its line", async () => {
  const app = await openSearch();
  await app.type(FIELD, "needle");
  await app.waitFor("label:src/pets.ts:120 const needle = 1;");
  await app.waitUntil(() => requests(app).length > 0);
  expect(requests(app)).toEqual(["needle:false:::200"]);
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts().includes(`${FILE} 120:7`));
  await app.waitUntil(() => app.count("id:search-popup") === 0);
  expect(app.texts()).toContain("made 1");
});

test("the toggles reach the server and a broken expression is explained", async () => {
  const app = await openSearch();
  await app.type(FIELD, "(");
  await app.waitUntil(() => app.texts().includes("No matches.") || app.texts().includes("unclosed group"));
  await app.press("id:search-hidden");
  await app.press("id:search-ignored");
  await app.press("id:search-regex");
  await app.waitUntil(() => requests(app).at(-1) === "(:true:true:false:200");
  await app.waitUntil(() => app.texts().includes("This regular expression is not valid."));
  expect(app.texts()).toContain("unclosed group");
});

test("a match whose file is gone opens nothing and keeps the search open", async () => {
  const app = await openSearch();
  await app.type(FIELD, "gone");
  const row = "label:gone.ts:120 const gone = 1;";
  await app.waitFor(row);
  await app.press(row);
  await app.waitFor("text:none nowhere");
  expect(app.count("id:search-popup")).toBe(1);
});
