import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { composerReferenceKey, withComposerReferences } from "@/components/chat/composer/composerReferences";
import { sharedPageChipFor } from "@/components/chat/sharePages/received/addReceivedPageToChat";
import { openedPageAgentText } from "@/components/chat/sharePages/received/pageText";
import { readComposerAttachmentTarget } from "@/hooks/useComposerAddress";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { ReceivedPage } from "@/lib/received-pages/api";
import { addWebPanelReference } from "../../host/web-context-window";

export function attachReceivedPageToComposer(page: ReceivedPage): void {
  const target = readComposerAttachmentTarget();
  if (!target || !page.opened) return;
  const reference = { ...sharedPageChipFor(page), contextText: openedPageAgentText(page, null) };
  if (!addWebPanelReference(target, reference)) {
    const current = readLinkedReferences(target);
    useLinkedReferenceDrafts.getState().set(withComposerReferences(current, [reference]), target);
  }
  focusChatInput();
}

export function removeReceivedPageReference(target: ChatDraftIdentity | null, key: string): void {
  useLinkedReferenceDrafts.getState().set(readLinkedReferences(target).filter((reference) => composerReferenceKey(reference) !== key), target);
}
