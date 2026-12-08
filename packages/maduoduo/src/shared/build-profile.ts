export type MaduoduoBuildProfileId = 'internal' | 'customer' | 'channel';

export interface MaduoduoBuildProfileRules {
  customerModelMode: boolean;
  bundledModelConfig: boolean;
  showProviderCatalog: boolean;
}

export const DEFAULT_MADUODUO_BUILD_PROFILE_ID: MaduoduoBuildProfileId = 'internal';

export const MADUODUO_BUILD_PROFILE_RULES: Record<MaduoduoBuildProfileId, MaduoduoBuildProfileRules> = {
  internal: {
    customerModelMode: false,
    bundledModelConfig: true,
    showProviderCatalog: true,
  },
  customer: {
    customerModelMode: true,
    bundledModelConfig: false,
    showProviderCatalog: false,
  },
  channel: {
    customerModelMode: true,
    bundledModelConfig: false,
    showProviderCatalog: false,
  },
};

export const MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX = 'maduoduo-custom-';

export const isMaduoduoBuildProfileId = (value: unknown): value is MaduoduoBuildProfileId => (
  value === 'internal' || value === 'customer' || value === 'channel'
);

export const resolveMaduoduoBuildProfileId = (value: unknown): MaduoduoBuildProfileId => (
  isMaduoduoBuildProfileId(value) ? value : DEFAULT_MADUODUO_BUILD_PROFILE_ID
);

export const isMaduoduoCustomerModelProvider = (providerId: string): boolean => (
  providerId.startsWith(MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX)
);

export const buildProfileRules = (profileId: MaduoduoBuildProfileId): MaduoduoBuildProfileRules => (
  MADUODUO_BUILD_PROFILE_RULES[profileId]
);
