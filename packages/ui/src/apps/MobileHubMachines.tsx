import React from 'react';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { useMachineList } from '@/hooks/useMachineList';
import { useI18n } from '@/lib/i18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import type { MobileSavedConnection } from './mobileConnections';
import { phoneConnectTarget, type PhoneConnectTarget } from './mobileHubMachine';

export const MobileHubMachines: React.FC<{ hubLabel: string; connections: readonly MobileSavedConnection[]; onConnect: (target: PhoneConnectTarget) => void }> = ({ hubLabel, connections, onConnect }) => {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const { machines } = useMachineList(remoteMachines);
  const saved = new Set(connections.flatMap((connection) => (connection.serverId ? [connection.serverId] : [])));
  const unsaved = (machines ?? []).filter((machine) => machine.serverId && !saved.has(machine.serverId));
  if (unsaved.length === 0) return null;
  return (
    <MobileSheetSection title={t('mobile.instances.hub.title', { label: hubLabel })}>
      {unsaved.map((machine) => (
        <MobileSheetRow key={machine.id} onClick={() => onConnect(phoneConnectTarget(machine))}>
          <span className="block py-1.5">
            <span dir="auto" className="oc-ui-start-align block truncate">{machine.name}</span>
            <span className="block truncate typography-micro font-normal text-muted-foreground">{t('mobile.instances.hub.connect')}</span>
          </span>
        </MobileSheetRow>
      ))}
    </MobileSheetSection>
  );
};
