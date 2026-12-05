import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';

export const confirmPhoneEnterpriseMode = async (readPolicy: () => Promise<boolean | null>): Promise<boolean | null> =>
  (getRuntimeApiBaseUrl() ? readPolicy() : false);
