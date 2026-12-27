import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { holdForDraft } from "@/stores/useHeldQueuedSendStore";
import { useInputStore, type SyntheticContextPart } from "@/sync/input-store";
import { withContextIds } from "@/sync/synthetic-context-part";

export const takePendingParts = (mailbox: string | null) => withContextIds(useInputStore.getState().consumePendingSyntheticParts(mailbox) ?? []);

export function holdPendingParts(identity: ChatDraftIdentity | null, parts: readonly SyntheticContextPart[]): void {
  if (parts.length > 0) holdForDraft(identity, { goal: null, synthetic: withContextIds(parts) });
}
