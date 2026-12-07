import { machineConnectProblemText } from '@/components/sections/account/machineConnectProblem';
import { useI18n } from '@/lib/i18n';
import type { AccountWindowAction } from './useAccountWindows';

export function AccountWindowNotice({ action, name }: { action: AccountWindowAction | null | undefined; name: string }) {
  const { t } = useI18n();
  const state = action?.state;
  if (!state) return null;
  const text = state.phase === 'failed'
    ? machineConnectProblemText(t, state.problem, name)
    : t(state.phase === 'connecting' ? 'settings.account.machines.connecting' : 'settings.machines.window.approvalNeeded');
  return <span role="status" dir="auto" className={state.phase === 'connecting' ? 'block typography-meta text-muted-foreground' : 'block typography-meta text-[var(--status-warning-text)]'}>{text}</span>;
}
