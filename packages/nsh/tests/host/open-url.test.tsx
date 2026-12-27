import { expect, open, test } from "nsh/test";

test("reserved schemes stay closed at the gate and in the engine, and another app opens only after a yes", async () => {
  const app = await open("./open-url-app.tsx");
  await app.waitUntil(() => app.storage().done === "yes");
  expect(app.storage().failed).toBe(undefined);

  const { count, ...passed } = JSON.parse(app.storage().reserved);
  expect(count).toBeGreaterThan(30);
  expect(passed).toEqual({ gate: [], confirmed: [], engine: [], asked: [], guest: [] });

  expect(JSON.parse(app.storage().steps)).toEqual({
    outside: [true, true, true, false],
    unasked: false,
    engineTakesApps: true,
    asks: "\u0001 ZED://file/cancelled",
    trustedAfterOnce: [],
    trustedAfterTrust: ["zed"],
    otherSchemeStillAsks: "obsidian://open",
  });
  expect(app.openedUrls()).toEqual([
    "https://example.test/a", "http://example.test/b", "mailto:a@example.test?subject=Hi",
    "zed://file/engine", "zed://file/once", "zed://file/trusted", "zed://file/again",
  ]);
});
