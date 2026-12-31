import React from 'react';
import { toast } from '@/components/ui';
import { getElectronRuntime } from '@/lib/desktopRuntime';
import { isDesktopSafeStart } from '@/lib/desktopSafeStart';
import { useI18n } from '@/lib/i18n';

export const useDesktopStartNotices = (ready: boolean): void => {
  const { t } = useI18n();
  const shownRef = React.useRef(false);
  React.useEffect(() => {
    if (!ready || shownRef.current) return;
    shownRef.current = true;
    if (isDesktopSafeStart()) {
      toast.info(t('desktopSafeStart.title'), {
        description: t('desktopSafeStart.description'),
        duration: Infinity,
      });
    }
    getElectronRuntime()?.takeWindowTransparencyFailure?.().then((failed) => {
      if (!failed) return;
      toast.info(t('windowTransparencyFailure.title'), {
        description: t('windowTransparencyFailure.description'),
        duration: Infinity,
      });
    }).catch((error) => console.warn('[desktop] could not read the last start result', error));
  }, [ready, t]);
};
