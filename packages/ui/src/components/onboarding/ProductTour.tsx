import React from 'react';
import { useConnectProviderAction } from '@/components/chat/useConnectProviderAction';
import { useProviderIntegrations } from '@/components/sections/providers/useProviderIntegrations';
import { useDeviceClientAuth } from '@/components/sections/remote-instances/useDeviceClientAuth';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { sessionEvents } from '@/lib/sessionEvents';
import { saveAppearanceLocale } from '@/lib/settings/appearanceLocale';
import { useConfigStore } from '@/stores/useConfigStore';
import { useEnterpriseMode, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { TourDialog, type TourDialogProps } from './TourDialog';

function ProviderTour(props: Omit<TourDialogProps, 'models'>) {
  const { catalog, integrationsLoadFailed } = useProviderIntegrations(null, getRuntimeKey());
  const connect = useConnectProviderAction(null, () => {});
  const claude = catalog ? catalog.integrations.some((item) => item.id === 'claude-agent')
    : integrationsLoadFailed ? false : undefined;
  const free = useConfigStore((s) => s.providersLoaded ? s.providers.some((provider) => provider.id === 'opencode'
    && provider.models.some((model) => model.cost.some((rate) => !rate.tier && rate.input === 0 && rate.output === 0))) : undefined);
  return <TourDialog {...props} models={{ claude, free, connect }} />;
}

export function ProductTour({ hidden, onClose }: Pick<TourDialogProps, 'hidden' | 'onClose'>) {
  const enterprise = useEnterpriseMode();
  const machines = useEnterprisePolicyStore((s) => s.remoteMachines);
  const phone = Boolean(useDeviceClientAuth().deviceAuth);
  const props = {
    hidden, onClose, machines, phone,
    onLocale: saveAppearanceLocale,
    onProject: () => sessionEvents.requestDirectoryDialog(),
  };
  return enterprise ? <TourDialog {...props} models={null} /> : <ProviderTour {...props} />;
}
