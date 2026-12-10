import { expect, open, test } from "nsh/test";

const KEY = "app-link-trust-store";

test("a persisted store hydrates from the app's storage before its first read and writes its changes back", async () => {
  const app = await open("./persist-app.tsx", {
    platform: "macos",
    storage: { [KEY]: JSON.stringify({ state: { trustedSchemes: ["obsidian"] }, version: 1 }) },
  });
  expect(app.texts()).toContain("schemes:obsidian");
  expect(app.texts()).toContain("durable:true");

  await app.press("id:trust-linear");
  expect(app.texts()).toContain("schemes:linear,obsidian");
  await app.waitUntil(() => (app.storage()[KEY] ?? "").includes("linear"));
  expect(JSON.parse(app.storage()[KEY])).toEqual({ state: { trustedSchemes: ["linear", "obsidian"] }, version: 1 });
});

test("a store with nothing stored starts from its initial state", async () => {
  const app = await open("./persist-app.tsx", { platform: "macos" });
  expect(app.texts()).toContain("schemes:");
  expect(app.storage()[KEY]).toBeUndefined();
});

test("persist without a storage of its own keeps its state in the app's storage", async () => {
  const app = await open("./persist-app.tsx", {
    platform: "macos",
    storage: { "nsh-prefs": JSON.stringify({ state: { density: "compact" }, version: 0 }) },
  });
  expect(app.texts()).toContain("density:compact");
  await app.press("id:dense");
  await app.waitUntil(() => (app.storage()["nsh-prefs"] ?? "").includes("dense"));
  expect(JSON.parse(app.storage()["nsh-prefs"])).toEqual({ state: { density: "dense" }, version: 0 });
});
