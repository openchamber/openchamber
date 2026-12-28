import React from 'react';
import { peekMessageFocus, subscribeMessageFocus } from '@/lib/router/messageFocus';

export const useSideOpenOfSession = (sessionId: string | null, onOpen: () => void): void => {
  const onOpenRef = React.useRef(onOpen);
  React.useLayoutEffect(() => { onOpenRef.current = onOpen; });
  React.useEffect(() => {
    if (!sessionId) return;
    const notify = () => {
      if (peekMessageFocus(sessionId, true)?.source === 'guest') onOpenRef.current();
    };
    notify();
    return subscribeMessageFocus(notify);
  }, [sessionId]);
};
