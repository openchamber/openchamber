import { expect, open, test } from "nsh/test";

const openPage = (scenario: string) => open("./space-places-page-app.tsx", { platform: "macos", width: 1000, height: 1200, host: { params: { scenario } } });
const checking = "text:Checking places…";

test("Settings reads the places, their disk and their spaces from the server", async () => {
  const app = await openPage("places");
  await app.waitFor("text:Docker 29.0 is running.");
  await app.waitFor("text:Spaces and their image take 2\u00a0GB of disk.");
  await app.waitFor("text:Spaces here: 1 running, 1 stopped.");
  expect(app.shows(checking)).toBe(false);
  expect(app.shows("text:Old prototype")).toBe(true);
  expect(app.shows("text:build-box")).toBe(true);
  expect(app.shows("text:Far away")).toBe(true);
  const reads: string[] = JSON.parse(app.storage()["space-places.reads"] ?? "[]");
  expect(reads.filter((route) => route === "/places")).toHaveLength(1);
});

test("a failed read of the places says so, and Try again reads them", async () => {
  const app = await openPage("failed");
  await app.waitFor("text:Could not check places: Space is busy. Try again shortly.");
  expect(app.shows(checking)).toBe(false);
  await app.press("text:Try again");
  await app.waitFor("text:Docker 29.0 is running.");
});

test("a failed read of the spaces is not shown as a place without spaces", async () => {
  const app = await openPage("journey");
  await app.waitFor("text:Could not load spaces: Space is busy. Try again shortly.");
  expect(app.shows("text:Docker 29.0 is running.")).toBe(true);
});

test("a place without spaces shows neither a count nor an error", async () => {
  const app = await openPage("empty");
  await app.waitFor("text:Spaces and their image take 2\u00a0GB of disk.");
  expect(app.texts().filter((text) => /^(Spaces here|Could not)/.test(text))).toEqual([]);
  const reads: string[] = JSON.parse(app.storage()["space-places.reads"] ?? "[]");
  expect(reads.filter((route) => route === "/places/docker/disk")).toHaveLength(1);
});
