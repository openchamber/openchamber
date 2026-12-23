import React from 'react';
import type { IconName } from '@/components/icon/icons';
import { useI18n } from '@/lib/i18n';
import { UnderMachineContext } from '../works/underMachine';
import type { RowPlace } from '../types';

export type RowPlaceMark = { place: RowPlace; label: string };

export const rowPlaceIcon = (place: RowPlace): IconName => (place === 'space' ? 'instance' : 'machine');

export const useRowPlaceMark = (place: RowPlace | null, machineName: string | null): RowPlaceMark | null => {
  const { t } = useI18n();
  const underMachine = React.useContext(UnderMachineContext);
  if (!place || (place === 'machine' && underMachine)) return null;
  if (place === 'space') return { place, label: t('sessions.sidebar.group.space') };
  return { place, label: machineName ? t('sessions.sidebar.group.machineNamed', { machine: machineName }) : t('sessions.sidebar.group.machine') };
};
