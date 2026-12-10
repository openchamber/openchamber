import { test } from "bun:test";

import { assertHotModulesIdle } from "../hot-idle";

test("with packages/ui's app-level bridges and the live contracts active, the hot sync modules they reach stay idle through the stream and the scroll", async () => {
  await assertHotModulesIdle({
    entry: "tools/hot-idle/proofs/live-app.tsx",
    hot: ["sync/optimistic.ts", "sync/eviction.ts", "sync/message-ordering.ts", "sync/sanitize.ts", "sync/session-cache.ts", "sync/session-event-freshness.ts"],
  });
}, 30 * 60_000);
