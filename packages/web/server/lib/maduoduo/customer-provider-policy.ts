export type MaduoduoBuildProfile = 'internal' | 'customer' | 'channel';

export const CUSTOMER_PROVIDER_NOT_ALLOWED = 'CUSTOMER_PROVIDER_NOT_ALLOWED';

export const MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX = 'maduoduo-custom-';
const CHANNEL_EXCLUDED_SERVICE_PREFIX = `${MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX}custom-`;
const LEGACY_CUSTOMER_PROVIDER_IDS = new Set(['MaDuoDuo']);

export const resolveMaduoduoBuildProfile = (value: string | undefined): MaduoduoBuildProfile => (
  value === 'customer' || value === 'channel' ? value : 'internal'
);

export const getMaduoduoBuildProfile = (): MaduoduoBuildProfile => (
  resolveMaduoduoBuildProfile(process.env.MADUODUO_BUILD_PROFILE)
);

export const isCustomerModelProviderId = (providerID: string): boolean => (
  providerID.startsWith(MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX)
);

export const isCustomerProviderAllowed = (
  providerID: string,
  profile: MaduoduoBuildProfile = getMaduoduoBuildProfile(),
): { allowed: true } | { allowed: false; code: typeof CUSTOMER_PROVIDER_NOT_ALLOWED } => {
  if (profile === 'internal') return { allowed: true };
  if (LEGACY_CUSTOMER_PROVIDER_IDS.has(providerID)) return { allowed: true };
  if (!isCustomerModelProviderId(providerID)) {
    return { allowed: false, code: CUSTOMER_PROVIDER_NOT_ALLOWED };
  }
  if (profile === 'channel' && providerID.startsWith(CHANNEL_EXCLUDED_SERVICE_PREFIX)) {
    return { allowed: false, code: CUSTOMER_PROVIDER_NOT_ALLOWED };
  }
  return { allowed: true };
};
