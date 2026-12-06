import type { MachineConnectProblem } from '@/lib/account/machineConnectFlow';
import type { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

export const machineConnectProblemText = (t: T, problem: MachineConnectProblem, machine: string): string => {
  switch (problem) {
    case 'machine_not_enrolled': return t('settings.account.machines.refused.notEnrolled', { machine });
    case 'device_not_member': return t('settings.account.machines.refused.notMember', { machine });
    case 'bad_proof': return t('settings.account.machines.refused.badProof', { machine });
    case 'route_refused': return t('settings.account.machines.routeRefused', { machine });
    case 'failed': return t('settings.account.machines.connectFailed');
  }
};
