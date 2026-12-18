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

export { contextCarriersForMessage, patchSessionMetadata, reconcileExternallyDeletedSession, restoreContextPartsToInput, runRevertOperation, setContextObligatoryMessage };

export function bridgeRunPromptActions(runtime: SyncRuntime) {
  setActionRefs(runtime.childStores, runtime.currentDirectory.get);
  setOptimisticRefs(() => {}, () => {});
}
