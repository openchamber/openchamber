import React from 'react';
import { opencodeClient } from '@/lib/opencode/client';
import type { Part } from '@/lib/opencode/model';

export const useFetchedSessionMessageParts = (
  sessionID: string,
  messageID: string | undefined,
  directory: string | null | undefined,
  enabled: boolean,
): Part[] | undefined => {
  const [fetched, setFetched] = React.useState<{ messageID: string; parts: Part[] } | undefined>(undefined);
  React.useEffect(() => {
    if (!enabled || !messageID) return;
    let cancelled = false;
    opencodeClient.getSessionMessage(sessionID, messageID, directory)
      .then(({ parts }) => { if (!cancelled) setFetched({ messageID, parts }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [directory, enabled, messageID, sessionID]);
  return fetched && fetched.messageID === messageID ? fetched.parts : undefined;
};
