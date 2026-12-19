import {
  contextCarriersForMessage,
  patchSessionMetadata,
  reconcileExternallyDeletedSession,
  restoreContextPartsToInput,
  runRevertOperation,
  setActionRefs,
  setContextObligatoryMessage,
  setOptimisticRefs,
} from "@/sync/session-actions";
import type { SyncRuntime } from "@/sync/sync-runtime-context";

import { addPendingPrompt, admitPendingPrompt, dropPendingContexts, dropPendingPrompt } from "../chat/pending-prompts";

export { contextCarriersForMessage, patchSessionMetadata, reconcileExternallyDeletedSession, restoreContextPartsToInput, runRevertOperation, setContextObligatoryMessage };

export function bridgeSessionActions(runtime: SyncRuntime) {
  setActionRefs(runtime.childStores, runtime.currentDirectory.get);
  const taken = ({ messageID }: { messageID: string }) => admitPendingPrompt(messageID);
  const failed = ({ messageID }: { messageID: string }) => {
    dropPendingPrompt(messageID);
    dropPendingContexts(new Set([messageID]));
  };
  setOptimisticRefs(addPendingPrompt, failed, taken, taken);
}
