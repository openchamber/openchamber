import { expect, test } from 'bun:test';
import { readLinkedReferences } from '@/components/chat/composer/linkedReferenceDrafts';
import { referencesLinkedIn, markSharedPages, withSharedPageMarkers } from '@/components/chat/composer/referenceLinks';
import { createChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { restorePageReferences } from './restore-page-references';

test('editing a prompt restores page chips to the target draft and rollback removes them', () => {
    const target = createChatDraftIdentity('runtime', '/project', 'session');
    const page = { kind: 'shared-page', host: 'relay.dev', title: 'Review', receivedId: 'rp_1', opened: true };
    const restored = restorePageReferences('See [Page 01234567].', [
        { metadata: { openchamberContext: { ...page, marker: '[Page 01234567]' } } },
        { metadata: { openchamberContext: { ...page, receivedId: 'rp_2' } } },
    ], target);
    expect(restored.text).toBe('See https://relay.dev/p/rp_1. https://relay.dev/p/rp_2 ');
    const references = referencesLinkedIn(restored.text, readLinkedReferences(target));
    expect(references).toHaveLength(2);
    expect(/^See \[Page [a-f0-9]{8}\]\. \[Page [a-f0-9]{8}\] $/.test(withSharedPageMarkers(restored.text, markSharedPages(references)))).toBe(true);
    restored.rollback?.();
    expect(readLinkedReferences(target)).toHaveLength(0);
});
