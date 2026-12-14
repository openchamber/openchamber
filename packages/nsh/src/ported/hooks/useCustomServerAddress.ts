import { untracked } from "nsh";

import { useCallback, useEffect, useState } from "../../state/hooks/react";

export function useCustomServerAddress(
  serverUrl: string,
  approveSpeechServer: (url: string) => Promise<boolean>,
  isFieldFocused?: () => boolean,
) {
  const [committedUrl, commitUrl] = useState(serverUrl);
  useEffect(() => {
    if (isFieldFocused && !untracked(isFieldFocused)) commitUrl(serverUrl);
  }, [serverUrl, isFieldFocused]);
  const [keyRevision, setKeyRevision] = useState(0);
  const reloadVoices = useCallback(() => setKeyRevision((revision) => revision + 1), [setKeyRevision]);
  const keyServer = serverUrl.trim() === committedUrl.trim() ? committedUrl.trim() : null;

  const approveAddress = useCallback(() => {
    if (!keyServer) return;
    void approveSpeechServer(keyServer).then((changed) => { if (changed) reloadVoices(); });
  }, [approveSpeechServer, keyServer, reloadVoices]);

  return { committedUrl, commitUrl, keyRevision, keyServer, reloadVoices, approveAddress };
}
