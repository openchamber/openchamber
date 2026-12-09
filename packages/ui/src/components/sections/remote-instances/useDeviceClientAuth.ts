import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

export const useDeviceClientAuth = () => {
  const { clientAuth } = useRuntimeAPIs();
  const devicesBlocked = useEnterprisePolicyStore((state) => state.devicesBlocked);
  return { clientAuth, deviceAuth: devicesBlocked ? null : clientAuth };
};
