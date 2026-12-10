import { test } from "bun:test";
import { accessSync, constants, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";

import { assertHotModulesIdle, type ConnectedProof } from "../hot-idle";
import { withConnectedStand } from "./connected-stand.mjs";

test("with packages/ui's app-level bridges and the live contracts active, the hot sync modules they reach stay idle through the stream and the scroll", async () => {
  const configured = process.env.OPENCHAMBER_NSH_PROOF_LOGS_DIR;
  if (!configured?.trim()) throw new Error("Set OPENCHAMBER_NSH_PROOF_LOGS_DIR to the job's evidence directory");
  const target = path.resolve(configured);
  mkdirSync(target, { recursive: true });
  const logsDir = realpathSync(target);
  const scratch = path.join(realpathSync(path.resolve(import.meta.dir, "../../../..")), "nsh-hot-idle");
  if (logsDir === scratch || logsDir.startsWith(scratch + path.sep)) {
    throw new Error("The job's evidence directory must be outside nsh-hot-idle");
  }
  accessSync(logsDir, constants.W_OK);
  await withConnectedStand({ logsDir }, (connected: ConnectedProof) => assertHotModulesIdle({
    connected,
    out: path.join(logsDir, "hot-idle"),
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
  }));
}, 30 * 60_000);
