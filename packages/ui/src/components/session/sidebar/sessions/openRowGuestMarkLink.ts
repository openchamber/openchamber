import { toast } from '@/components/ui';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { machineOfGuest } from '@/lib/guests/machine-store';
import type { RowGuestMark } from '@/lib/guests/marks';
import { openGuestUrl, openMachineUrl } from '@/lib/guests/open-url';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { isLoopbackHttpUrl } from '@/lib/url';

export const openRowGuestMarkLink = async (mark: RowGuestMark, row: { directory: string | null; open: () => void } | null): Promise<void> => {
  if (!mark.url) return;
  const visibleDirectory = resolveEffectiveDirectory() ?? null;
  if (machineOfGuest(mark.guestId) === null) {
    await openGuestUrl(mark.url, visibleDirectory, true);
    return;
  }
  const onMachine = isLoopbackHttpUrl(mark.url);
  if (onMachine) row?.open();
  if (await openMachineUrl(mark.url, onMachine ? row?.directory ?? null : visibleDirectory)) return;
  toast.error(formatMessage(useI18nStore.getState().dictionary, 'contextPanel.plugin.machineLinkRefused'));
};
