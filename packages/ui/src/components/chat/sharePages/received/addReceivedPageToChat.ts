import type { ReceivedPage } from '@/lib/received-pages/api';
import { sendToOwnerComposer } from '@/lib/contextWindow/ownerComposer';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import type { ComposerReference } from '../../composer/composerReferences';
import { focusChatInput } from '../../composer/editor/dom';
import { resolveChatDraftIdentity } from '../../composer/input/composerDraftIdentity';
import { readLinkedReferences } from '../../composer/linkedReferenceDrafts';
import { usePendingComposerReferences, type ComposerReferenceHandoff } from '../../composer/pendingComposerReferences';

import { unopenedPageAgentText } from './pageText';

type SharedPageReference = Extract<ComposerReference, { kind: 'shared-page' }>;

export const sharedPageChipFor = (page: Pick<ReceivedPage, 'receivedId' | 'host' | 'title' | 'opened'>): SharedPageReference => ({
  kind: 'shared-page',
  shareKey: page.receivedId,
  receivedId: page.receivedId,
  host: page.host,
  title: page.title,
  opened: page.opened,
  contextText: unopenedPageAgentText(page.host),
});

export const holdsSharedPage = (references: readonly ComposerReference[], receivedId: string): boolean => (
  references.some((reference) => reference.kind === 'shared-page' && reference.receivedId === receivedId)
);

const composerHolds = (target: ComposerReferenceHandoff, receivedId: string): boolean => {
  if (holdsSharedPage(readLinkedReferences(resolveChatDraftIdentity(null)), receivedId)) return true;
  return usePendingComposerReferences.getState().pending.some((entry) => (
    JSON.stringify(entry.target) === JSON.stringify(target) && holdsSharedPage(entry.references, receivedId)
  ));
};

export function addReceivedPageToChat(page: Pick<ReceivedPage, 'receivedId' | 'host' | 'title' | 'opened'>): void {
  const current = useSessionUIStore.getState();
  if (sendToOwnerComposer({
    kind: 'ask-about-page',
    sessionId: current.currentSessionId,
    draftId: current.newSessionDraft.open ? current.newSessionDraft.draftId : null,
    page: { receivedId: page.receivedId, host: page.host, title: page.title, opened: page.opened },
  })) {
    focusChatInput();
    return;
  }
  if (!current.currentSessionId && !current.newSessionDraft.open) current.openNewSessionDraft({ target: 'chat' });
  const state = useSessionUIStore.getState();
  const draft = state.newSessionDraft;
  const target: ComposerReferenceHandoff | null = draft?.open
    ? (draft.workDraftId ? { kind: 'draft', workDraftId: draft.workDraftId, runtimeKey: getRuntimeKey() } : null)
    : state.currentSessionId ? { kind: 'session', sessionId: state.currentSessionId } : null;
  if (target && !composerHolds(target, page.receivedId)) {
    usePendingComposerReferences.getState().push([sharedPageChipFor(page)], target);
  }
  useUIStore.getState().closeMainSurfaces();
  requestAnimationFrame(() => focusChatInput());
}
