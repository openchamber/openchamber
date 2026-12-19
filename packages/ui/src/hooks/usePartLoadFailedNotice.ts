import React from 'react';

import { toast } from '@/components/ui/toast';
import { subscribePartLoadFailed } from '@/lib/chunkLoadRecovery';
import { useI18n } from '@/lib/i18n';
import { pageWindow } from '@/lib/pageWindow';

const PART_LOAD_FAILED_TOAST_ID = 'part-load-failed';

export const usePartLoadFailedNotice = (): void => {
  const { t } = useI18n();

  React.useEffect(() => subscribePartLoadFailed(() => {
    toast.error(t('partLoadFailed.title'), {
      id: PART_LOAD_FAILED_TOAST_ID,
      description: t('partLoadFailed.description'),
      duration: Infinity,
      action: {
        label: t('partLoadFailed.reload'),
        onClick: () => pageWindow().location.reload(),
      },
    });
  }), [t]);
};
