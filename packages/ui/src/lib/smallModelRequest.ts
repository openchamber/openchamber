import { toast } from 'sonner';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { readOpenCodeTrustRefusal } from '@/lib/opencodeTrust';
import { runtimeFetch, type RuntimeFetchOptions } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';

const SMALL_MODEL_TOAST_ID = 'small-model-unavailable';
const SMALL_MODEL_TRUST_TOAST_ID = 'small-model-trust-required';

const notifySmallModelUnavailable = (): void => {
  const dictionary = useI18nStore.getState().dictionary;
  toast.error(formatMessage(dictionary, 'smallModel.toast.unavailable.title'), {
    id: SMALL_MODEL_TOAST_ID,
    description: formatMessage(dictionary, 'smallModel.toast.unavailable.description'),
    action: {
      label: formatMessage(dictionary, 'smallModel.toast.unavailable.action'),
      onClick: () => useUIStore.getState().openSettingsAt('sessions', 'sessions.small-model'),
    },
  });
};

const notifyFailedResponse = async (response: Response, isCurrentVisit: () => boolean): Promise<void> => {
  const refusal = await readOpenCodeTrustRefusal(response);
  if (!isCurrentVisit()) return;
  if (!refusal) {
    notifySmallModelUnavailable();
    return;
  }
  const message = refusal.error ?? formatMessage(useI18nStore.getState().dictionary, 'chat.trustPaused.text', { name: refusal.directory });
  toast.error(message, { id: SMALL_MODEL_TRUST_TOAST_ID });
};

export async function requestSmallModel(
  init: RuntimeFetchOptions,
  options: { silentStatuses?: number[]; notifyOnError?: boolean } = {},
): Promise<Response> {
  const isCurrentVisit = captureRuntimeInstance();
  try {
    const response = await runtimeFetch('/api/small-model/generate', init);
    if (options.notifyOnError !== false && !response.ok && !options.silentStatuses?.includes(response.status)) {
      await notifyFailedResponse(response, isCurrentVisit);
    }
    return response;
  } catch (error) {
    if (options.notifyOnError !== false && isCurrentVisit()) notifySmallModelUnavailable();
    throw error;
  }
}
