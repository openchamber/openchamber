import { toast } from '@/components/ui';
import { setGitWorktreePinned } from '@/lib/gitApi';
import type { I18nKey, I18nParams } from '@/lib/i18n';

export const saveWorktreePin = async (
  directory: string,
  pin: boolean,
  list: string | null,
  t: (key: I18nKey, params?: I18nParams) => string,
): Promise<void> => {
  try {
    await setGitWorktreePinned(directory, pin, list);
  } catch (error) {
    toast.error(pin ? t('sessions.sidebar.work.pin.failed') : t('sessions.sidebar.work.unpin.failed'), {
      description: error instanceof Error ? error.message : undefined,
    });
  }
};
