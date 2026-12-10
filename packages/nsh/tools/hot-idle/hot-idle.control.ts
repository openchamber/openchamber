import { expect, test } from "bun:test";

import { assertHotModulesIdle } from "./hot-idle";

test("a packages/ui module that runs while the reply streams fails the proof", async () => {
  await expect(assertHotModulesIdle({ entry: "tools/hot-idle/control-app.tsx", hot: ["lib/fileSize.ts"], maxStreamJsMs: 10_000, maxStreamJsRatio: 100, maxCommitJsMs: 1_000 }))
    .rejects.toThrow("lib/fileSize.ts: ran while the reply streamed or the transcript scrolled");
}, 30 * 60_000);

test("the timer's module counts as active while the reply streams", async () => {
  const report = await assertHotModulesIdle({ entry: "tools/hot-idle/control-app.tsx", hot: [], activeDuringStream: ["lib/fileSize.ts"], maxStreamJsMs: 10_000, maxStreamJsRatio: 100, maxCommitJsMs: 1_000 });
  expect(report.activeDuringStream[0]?.linesRunDuringStreamAndScroll.length).toBeGreaterThan(0);
}, 30 * 60_000);

test("the same replay without that call keeps it idle and not active", async () => {
  await expect(assertHotModulesIdle({ entry: "App.tsx", hot: [], activeDuringStream: ["lib/fileSize.ts"], maxStreamJsMs: 10_000, maxCommitJsMs: 1_000 })).rejects.toThrow("lib/fileSize.ts: did not run while the reply streamed");
}, 30 * 60_000);

test("the same replay without that call keeps it idle", async () => {
  const report = await assertHotModulesIdle({ entry: "App.tsx", hot: ["lib/fileSize.ts"], maxStreamJsMs: 10_000, maxCommitJsMs: 1_000 });
  expect(report.modules).toEqual([{ module: "lib/fileSize.ts", loaded: true, linesRunDuringStreamAndScroll: [], functionsRunDuringStreamAndScroll: [] }]);
}, 30 * 60_000);
