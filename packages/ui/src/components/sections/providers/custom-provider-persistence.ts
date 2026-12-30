import { z } from 'zod';
import { toast } from '@/components/ui';
import { writeMachineProviderIcon } from '@/lib/customProviderIcons';
import { uploadProviderLogo } from '@/lib/customProviderLogos';
import type { useI18n } from '@/lib/i18n';
import { updateDesktopSettings } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useUIStore } from '@/stores/useUIStore';
import {
  buildIntegrationKeyRequest,
  buildProviderUpsertRequest,
  type CustomProviderPersistPlan,
  type ProviderConfigScope,
} from './custom-provider-form';
import { providerCreationAttempt } from './provider-creation-attempt';
import { storeCustomProviderKey } from './provider-key-writes';
import type { useLocalProviderLogoPlan } from './useLocalProviderLogoPlan';

type PersistenceTarget = {
  directory: string | null;
  remote: boolean;
  current: () => boolean;
  resolveScope: () => ProviderConfigScope;
};

type PersistenceFeedback = {
  t: ReturnType<typeof useI18n>['t'];
  onConfigWritten: (confirmed: boolean) => void;
  onKeyFailure: (created: boolean) => void;
  onSaved: (finishAttempt: () => void) => void;
  setCustomProviderIcon: ReturnType<typeof useUIStore.getState>['setCustomProviderIcon'];
  applyLogoPlan: ReturnType<typeof useLocalProviderLogoPlan>['applyLogoPlan'];
};

const REFUSALS = {
  provider_disabled: 'settings.providers.page.custom.error.providerID.disabled',
  provider_key_shared: 'settings.providers.page.custom.error.providerID.keyShared',
  provider_key_unknown: 'settings.providers.page.toast.customProviderSaveFailed',
} as const;
const refusalSchema = z.object({ code: z.enum(['provider_disabled', 'provider_key_shared', 'provider_key_unknown']) });

export async function persistCustomProvider(
  plan: CustomProviderPersistPlan,
  { directory, remote, current, resolveScope }: PersistenceTarget,
  { t, onConfigWritten, onKeyFailure, onSaved, setCustomProviderIcon, applyLogoPlan }: PersistenceFeedback,
) {
  const keyRequest = buildIntegrationKeyRequest(plan);
  const upsertBody = buildProviderUpsertRequest(plan, { scope: resolveScope() });
  const attempt = remote && directory ? providerCreationAttempt(directory, plan.providerID) : null;
  const response = await runtimeFetch(remote ? '/api/provider/create/machine' : '/api/provider', {
    directory,
    query: directory ? { directory } : { machineOnly: '1' },
    method: remote ? 'POST' : 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(remote ? { ...upsertBody, attempt: attempt?.begin(), key: keyRequest?.key } : upsertBody),
  }).catch((error: unknown) => {
    if (current()) onConfigWritten(false);
    throw error;
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 410 || payload?.attemptRetired === true) attempt?.finish();
    if (response.status >= 500 && current()) onConfigWritten(false);
    const refusal = refusalSchema.safeParse(payload).data;
    if (refusal) throw new Error(t(REFUSALS[refusal.code], { provider: plan.providerID }));
    throw new Error(payload?.error || t('settings.providers.page.toast.customProviderSaveFailed'));
  }
  if (!current()) return;
  onConfigWritten(true);
  if (keyRequest && !remote) {
    try {
      await storeCustomProviderKey(directory, keyRequest);
    } catch (error) {
      onKeyFailure(payload?.created === true);
      throw error;
    }
  }

  if (!current()) return;
  if (remote && directory) {
    if (plan.icon) await writeMachineProviderIcon(directory, plan.providerID, plan.icon).catch(() => {
      if (current()) toast.error(t('settings.common.status.saveFailedReason', { reason: t('settings.providers.page.custom.field.icon.label') }));
    });
    if (current() && plan.logo.kind === 'upload') await uploadProviderLogo(plan.providerID, plan.logo.file, directory).catch((error) => {
      if (current()) toast.error(t('settings.providers.page.logo.toast.uploadFailed', { reason: error instanceof Error ? error.message : String(error) }));
    });
    if (!current()) return;
  } else {
    const nextCustomProviderIcons = { ...useUIStore.getState().customProviderIcons };
    if (plan.icon) nextCustomProviderIcons[plan.providerID] = plan.icon;
    else delete nextCustomProviderIcons[plan.providerID];
    await updateDesktopSettings({ customProviderIcons: nextCustomProviderIcons });
    setCustomProviderIcon(plan.providerID, plan.icon);
    await applyLogoPlan(plan.providerID, plan.logo);
  }

  onSaved(() => attempt?.finish());
}
