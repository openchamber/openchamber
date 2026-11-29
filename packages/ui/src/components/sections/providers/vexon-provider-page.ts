import { isVexonProviderId } from './vexon-providers';

interface VexonProviderPageState {
  locked: boolean;
  canHideModels: boolean;
  isEditableCustomProvider: boolean;
}

export const vexonProviderPageState = ({
  providerId,
  isConfigDefinedCustomProvider,
  isSettingsOnlyProvider,
}: {
  providerId: string;
  isConfigDefinedCustomProvider: boolean;
  isSettingsOnlyProvider: boolean;
}): VexonProviderPageState => {
  const locked = isVexonProviderId(providerId);
  return {
    locked,
    canHideModels: !isSettingsOnlyProvider && !locked,
    isEditableCustomProvider: isConfigDefinedCustomProvider && !locked,
  };
};
