import { withComposerReferences, type ComposerReference } from '@/components/chat/composer/composerReferences';
import { readLinkedReferences, useLinkedReferenceDrafts } from '@/components/chat/composer/linkedReferenceDrafts';
import { referenceTextLink, withMissingReferenceLinks } from '@/components/chat/composer/referenceLinks';
import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { readContextPart, type ContextCarrierPart } from '@/lib/messages/contextParts';

export function restorePageReferences(text: string, parts: readonly ContextCarrierPart[], target: ChatDraftIdentity | null) {
    const pages: ComposerReference[] = [];
    for (const part of parts) {
        const payload = readContextPart(part);
        if (payload?.kind !== 'shared-page' || !payload.receivedId) continue;
        const page: ComposerReference = {
            kind: 'shared-page', receivedId: payload.receivedId, shareKey: payload.receivedId,
            host: payload.host, title: payload.title || null, opened: false, contextText: '',
        };
        pages.push(page);
        if (payload.marker) text = text.replaceAll(payload.marker, () => referenceTextLink(page));
    }
    if (!pages.length || !target) return { text };
    const previous = readLinkedReferences(target);
    const store = useLinkedReferenceDrafts.getState();
    store.set(withComposerReferences(previous, pages), target);
    const restored = readLinkedReferences(target);
    return {
        text: withMissingReferenceLinks(text, pages),
        rollback: () => {
            if (readLinkedReferences(target) === restored) store.set(previous, target);
        },
    };
}
