import { test } from "bun:test";

import { assertHotModulesIdle } from "../hot-idle";

test("with packages/ui's app-level bridges and the live contracts active, the hot sync modules they reach stay idle through the stream and the scroll", async () => {
  await assertHotModulesIdle({
    entry: "tools/hot-idle/proofs/live-app.tsx",
    hot: ["sync/optimistic.ts", "sync/eviction.ts", "sync/message-ordering.ts", "sync/sanitize.ts", "sync/session-cache.ts", "sync/session-event-freshness.ts"],
    activeAtMount: [
      "src/state/i18n-bridge.ts",
      "src/state/sync-bridge.ts",
      "src/state/settings-bridge.ts",
      "src/state/runtime-apis-bridge.ts",
      "tools/hot-idle/proofs/stores-live.ts",
      "tools/hot-idle/proofs/contracts-live.ts",
      "src/chat/contracts/project-icon.ts",
      "src/chat/contracts/directory-action.ts",
      "src/chat/contracts/permission.ts",
      "stores/useUIStore.ts",
      "stores/useConfigStore.ts",
      "sync/session-ui-store.ts",
      "stores/useGlobalSessionsStore.ts",
      "stores/useProjectsStore.ts",
      "lib/persistence.ts",
    ],
    activeDuringStream: [
      "src/chat/ChatScreen.tsx",
      "src/stores/transcript.ts",
      "src/chat/contracts/permission.ts",
      "src/chat/contracts/directory-action.ts",
    ],
  });
}, 30 * 60_000);
