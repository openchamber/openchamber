import React from 'react';

import { invokeDesktopCommand } from '@/lib/desktopNative';
import { spaceIdOfLocation } from '@/lib/locations/location';

export const useSpacePreviewSession = (directory: string, startUrl: string, onFailed: (url: string) => void) => {
  const [ready, setReady] = React.useState(spaceIdOfLocation(directory) === null);
  const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const spaceId = spaceIdOfLocation(directory);
    if (spaceId === null) { setReady(true); return; }
    let active = true;
    setReady(false);
    void invokeDesktopCommand('desktop_space_preview_prepare', { spaceId })
      .then(() => { if (active) setReady(true); })
      .catch(() => { if (active) onFailed(startUrl || 'http://localhost/'); });
    return () => { active = false; };
  }, [attempt, directory, onFailed, startUrl]);
  return { ready, retry };
};
