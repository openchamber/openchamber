import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { MODULES } from "./load-graph.modules";
import { LOADING_KEY, RESULTS_KEY } from "./load-graph-run";

const loadAll = async (entry: string): Promise<Record<string, string>> => {
  const app: App = await open(entry, { platform: "macos" });
  await app.waitUntil(() => app.storage()[RESULTS_KEY] !== undefined, { timeout: 120_000 }).catch(() => {
    throw new Error(`${entry}: loading ${app.storage()[LOADING_KEY]} never finished`);
  });
  return JSON.parse(app.storage()[RESULTS_KEY] ?? "{}");
};

test("the window seam makes no packages/ui module NSH runs fail to load that loaded without it", async () => {
  const baseline = await loadAll("./load-graph-baseline-app.tsx");
  const seam = await loadAll("./load-graph-app.tsx");
  const regressions = Object.entries(seam).filter(([name]) => !(name in baseline));
  console.log(`load graph: ${MODULES.length} modules; without the seam ${Object.keys(baseline).length} fail, with it ${Object.keys(seam).length}`);
  for (const [name, reason] of Object.entries(seam)) console.log(`  with seam: ${name}: ${reason}`);
  expect(regressions).toEqual([]);
});
