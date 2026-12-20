import React from 'react';

import { holdPlaceThroughTopEdge } from '@/components/chat/lib/scroll/topEdgeHold';

export const useTranscriptTopEdgeHold = (scrollNode: HTMLElement | null, heldAtEnd: boolean): void => {
  const heldAtEndRef = React.useRef(heldAtEnd);
  heldAtEndRef.current = heldAtEnd;
  React.useEffect(() => {
    const root = scrollNode?.closest('[data-composer-bound]');
    if (!scrollNode || !root) return;
    return holdPlaceThroughTopEdge({ node: scrollNode, root, heldAtEnd: () => heldAtEndRef.current });
  }, [scrollNode]);
};
