import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

export const useDeviceClientAuth = () => {
  const { clientAuth } = useRuntimeAPIs();
  const devicesAllowed = useEnterprisePolicyStore((state) => state.status === 'known' && !state.devicesBlocked);
  return { clientAuth, deviceAuth: devicesAllowed ? clientAuth : null };
};
