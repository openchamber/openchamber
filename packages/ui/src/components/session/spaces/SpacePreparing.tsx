import React from 'react';

import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';

export const SpacePreparing: React.FC = () => {
  const { t } = useI18n();
  const unavailable = useDraftRemoteTarget()?.kind === 'unavailable';
  return (
    <div className="flex h-full items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
      {unavailable ? null : <Spinner className="h-4 w-4" />}
      <span>{t(unavailable ? 'spaces.draft.unavailable' : 'spaces.draft.preparing')}</span>
    </div>
  );
};
