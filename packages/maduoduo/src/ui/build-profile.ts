import {
  isMaduoduoCustomerModelProvider,
  resolveMaduoduoBuildProfileId,
  type MaduoduoBuildProfileId,
} from '@maduoduo/shared/build-profile';

const envProfileId = import.meta.env.VITE_MADUODUO_BUILD_PROFILE;

export const maduoduoBuildProfileId: MaduoduoBuildProfileId = resolveMaduoduoBuildProfileId(envProfileId);

export const isChannelBuild = maduoduoBuildProfileId === 'channel';

export const isCustomerModeBuild = maduoduoBuildProfileId === 'customer' || isChannelBuild;

export const isCustomerModelProvider = isMaduoduoCustomerModelProvider;
