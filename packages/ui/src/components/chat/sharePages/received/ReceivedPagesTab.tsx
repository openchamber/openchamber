import { openSession } from '@/lib/router/openSessionFromRoute';

import { SharedPagesList } from '../SharedPagesList';
import { useOpenReceivedPage } from './openReceivedPage';
import { useReceivedPagesStore } from './receivedPagesStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';

export function ReceivedPagesTab() {
  const openPage = useOpenReceivedPage();
  const pages = useReceivedPagesStore((state) => state.pages);
  const scrollerRef = useListScrollMemory(`received-pages:${getRuntimeKey()}`, { ready: pages !== null });
  return (
    <div ref={scrollerRef} className="h-full min-h-0 overflow-y-auto">
      <SharedPagesList onOpenReceived={(page, title) => openPage(page.receivedId, title)} onOpenSession={(sessionId) => { void openSession(sessionId); }} />
    </div>
  );
}
