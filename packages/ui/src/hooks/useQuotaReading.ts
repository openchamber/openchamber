import React from 'react';
import type { ProviderResult, QuotaProviderId } from '@/types';
import { useQuotaScope, useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';

export const useQuotaReading = (providerId: QuotaProviderId, enabled: boolean, machine: QuotaMachine = null): ProviderResult | undefined => {
  const reading = useQuotaScope(machine, (scope) => scope.results.find((result) => result.providerId === providerId));
  const fetchProviderQuota = useQuotaStore((state) => state.fetchProviderQuota);
  const missing = enabled && reading === undefined;
  React.useEffect(() => {
    if (missing) void fetchProviderQuota(providerId, false, machine);
  }, [fetchProviderQuota, machine, missing, providerId]);
  return reading;
};
