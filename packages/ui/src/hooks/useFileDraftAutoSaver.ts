import React from 'react';

import { registerFileDraftAutoSaver } from '@/lib/fileDrafts';

export const useFileDraftAutoSaver = (saver: ((path: string) => Promise<boolean>) | null): void => {
  React.useEffect(() => (saver ? registerFileDraftAutoSaver(saver) : undefined), [saver]);
};
