import React from 'react';
import { fetchLimitResets, type LimitResetList } from '@/lib/quota/fetchQuota';
import type { QuotaMachine } from '@/stores/useQuotaStore';
import type { QuotaProviderId } from '@/types';

type LimitResetProviderId = 'claude' | 'codex';

const isLimitResetProvider = (providerId: QuotaProviderId): providerId is LimitResetProviderId => providerId === 'claude' || providerId === 'codex';

type Lists = { machine: QuotaMachine; byProvider: Partial<Record<QuotaProviderId, LimitResetList>> };

export const useLimitResets = (machine: QuotaMachine, providerIds: readonly QuotaProviderId[], looking: boolean) => {
  const [lists, setLists] = React.useState<Lists>({ machine, byProvider: {} });
  const requests = React.useRef(new Map<string, number>());
  const withClaude = providerIds.includes('claude');
  const withCodex = providerIds.includes('codex');
  const wanted = React.useMemo(() => {
    const ids: LimitResetProviderId[] = [];
    if (withClaude) ids.push('claude');
    if (withCodex) ids.push('codex');
    return ids;
  }, [withClaude, withCodex]);

  const read = React.useCallback((ids: readonly QuotaProviderId[]) => Promise.all(ids.filter(isLimitResetProvider).map(async (providerId) => {
    const key = `${machine ?? ''}\0${providerId}`;
    const request = (requests.current.get(key) ?? 0) + 1;
    requests.current.set(key, request);
    const list = await fetchLimitResets(providerId, { machine }).catch(() => null);
    if (!list || requests.current.get(key) !== request) return;
    setLists((current) => {
      const byProvider = current.machine === machine ? { ...current.byProvider } : {};
      byProvider[providerId] = list;
      return { machine, byProvider };
    });
  })).then(() => undefined), [machine]);

  React.useEffect(() => {
    if (!looking || wanted.length === 0) return;
    void read(wanted);
  }, [looking, read, wanted]);

  const refresh = React.useCallback((providerId?: QuotaProviderId) => read(providerId ? [providerId] : wanted), [read, wanted]);
  const byProvider = lists.machine === machine ? lists.byProvider : {};

  return { lists: byProvider, refresh };
};
