import { formSignatureOf } from "@/components/chat/formDrafts"
import type { ChildStoreManager } from "./child-store"
import { useGlobalBlockingRequestsStore } from "./global-blocking-requests"

const heldSignatures = (stores: ChildStoreManager | null, sessionId: string, formId: string): string[] => [
  ...[...(stores?.children.values() ?? [])].flatMap((store) => store.getState().form?.[sessionId] ?? []),
  ...(useGlobalBlockingRequestsStore.getState().bySession.get(sessionId)?.forms ?? []),
].filter((form) => form.id === formId).map(formSignatureOf)

export function watchFormReplacement(stores: ChildStoreManager | null, sessionId: string, formId: string): () => boolean {
  const before = new Set(heldSignatures(stores, sessionId, formId))
  return () => before.size > 0 && heldSignatures(stores, sessionId, formId).some((signature) => !before.has(signature))
}

export const formReplacedError = (): Error => Object.assign(new Error("Form request not found: another form took its id"), { tag: "FormNotFoundError" })
