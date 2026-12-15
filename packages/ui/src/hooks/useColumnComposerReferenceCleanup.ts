import React from 'react';

import { usePendingComposerReferences } from '@/components/chat/composer/pendingComposerReferences';

export const useColumnComposerReferenceCleanup = (columnId: string): void => {
  React.useEffect(() => () => usePendingComposerReferences.getState().dropColumn(columnId), [columnId]);
};
