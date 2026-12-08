import {
  isMaduoduoCustomerModelProvider,
  resolveMaduoduoBuildProfileId,
  type MaduoduoBuildProfileId,
} from '../shared/build-profile.js';

export const maduoduoBuildProfileId: MaduoduoBuildProfileId = resolveMaduoduoBuildProfileId(
  process.env.MADUODUO_BUILD_PROFILE,
);

export const isMaduoduoCustomerMode = maduoduoBuildProfileId === 'customer' || maduoduoBuildProfileId === 'channel';

export const isMaduoduoCustomerModelProviderId = isMaduoduoCustomerModelProvider;
