import React from 'react';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useI18n } from '@/lib/i18n';
import { UnderMachineContext } from '../works/underMachine';
import type { RowPlace } from '../types';

export type RowPlaceMark = { place: RowPlace; label: string; nodeId?: string | null };

export const useRowPlaceMark = (place: RowPlace | null, machineName: string | null, directory: string | null): RowPlaceMark | null => {
  const { t } = useI18n();
  const underMachine = React.useContext(UnderMachineContext);
  if (!place || (place === 'machine' && underMachine)) return null;
  if (place === 'space') return { place, label: t('sessions.sidebar.group.space') };
  return { place, nodeId: nodeIdOfLocation(directory), label: machineName ? t('sessions.sidebar.group.machineNamed', { machine: machineName }) : t('sessions.sidebar.group.machine') };
};
