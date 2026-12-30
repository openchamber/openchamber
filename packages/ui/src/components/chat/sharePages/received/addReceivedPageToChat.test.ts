import { describe, expect, test } from 'bun:test';

import { useSessionUIStore } from '@/sync/session-ui-store';
import { resolveChatDraftIdentity } from '../../composer/input/composerDraftIdentity';
import { useLinkedReferenceDrafts } from '../../composer/linkedReferenceDrafts';
import { usePendingComposerReferences } from '../../composer/pendingComposerReferences';
import { addReceivedPageToChat, holdsSharedPage, sharedPageChipFor } from './addReceivedPageToChat';

describe('Add to chat', () => {
  const page = { receivedId: 'rp_1', host: 'share.openchamber.dev', title: 'Pick', opened: true };

  test('Ask agent opens a draft once, then reuses the unsent draft and the existing page', () => {
    const before = useSessionUIStore.getState();
    const raf = globalThis.requestAnimationFrame;
    Object.assign(globalThis, { requestAnimationFrame: () => 1 });
    try {
      useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...before.newSessionDraft, open: false } });
      addReceivedPageToChat(page);
      const draft = useSessionUIStore.getState().newSessionDraft;
      expect(draft.open).toBe(true);
      expect(draft.target).toBe('chat');
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      addReceivedPageToChat(page);
      const pending = usePendingComposerReferences.getState().pending;
      expect(pending).toHaveLength(1);
      expect(pending[0].target).toMatchObject({ kind: 'draft', workDraftId: draft.workDraftId });
      const identity = resolveChatDraftIdentity(null);
      const refs = usePendingComposerReferences.getState().consume(pending[0].target);
      useLinkedReferenceDrafts.getState().set(refs, identity);
      addReceivedPageToChat(page);
      expect(useSessionUIStore.getState().newSessionDraft.workDraftId).toBe(draft.workDraftId);
      expect(usePendingComposerReferences.getState().pending).toHaveLength(0);
      useLinkedReferenceDrafts.getState().clear(identity);
    } finally {
      useSessionUIStore.setState(before);
      Object.assign(globalThis, { requestAnimationFrame: raf });
    }
  });

  test('puts the page on the composer by its id, with no link or key', () => {
    const chip = sharedPageChipFor(page);
    expect(chip).toMatchObject({ kind: 'shared-page', shareKey: 'rp_1', receivedId: 'rp_1', title: 'Pick', opened: true });
    expect(JSON.stringify(chip)).not.toContain('/p/');
  });

  test('sees the page already on a composer, also as a chip pasted from its link', () => {
    const pasted = { ...sharedPageChipFor(page), shareKey: 'share.openchamber.dev/AbCdEfGhIjKlMnOpQrStUv' };
    expect(holdsSharedPage([pasted], 'rp_1')).toBe(true);
    expect(holdsSharedPage([{ ...pasted, receivedId: null }], 'rp_1')).toBe(false);
    expect(holdsSharedPage([], 'rp_1')).toBe(false);
  });
});
