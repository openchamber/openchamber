import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { getRuntimeKey } from '@/lib/runtime-switch';

import { useOpenSharedPage } from '../pageRoute';
import { useReceivedPagesStore } from '../received/receivedPagesStore';
import { PagesInbox } from './PagesInbox';

export function PagesTab() {
  const open = useOpenSharedPage();
  const ready = useReceivedPagesStore((state) => state.pages !== null);
  const scrollerRef = useListScrollMemory(`shared-pages:${getRuntimeKey()}`, { ready });
  return (
    <div ref={scrollerRef} className="h-full min-h-0 overflow-y-auto">
      <PagesInbox onOpen={open} />
    </div>
  );
}
