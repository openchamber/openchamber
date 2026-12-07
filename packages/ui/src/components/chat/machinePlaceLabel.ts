import type { useI18n } from '@/lib/i18n';

export function machinePlaceLabel(t: ReturnType<typeof useI18n>['t'], machine: string | undefined, chosenByAuto?: true): string {
  if (chosenByAuto) {
    return machine
      ? t('chat.dispatchedSession.autoChoseMachine', { machine })
      : t('chat.dispatchedSession.autoChoseThisComputer');
  }
  return machine ? t('chat.dispatchedSession.onMachine', { machine }) : t('chat.dispatchedSession.onThisComputer');
}
