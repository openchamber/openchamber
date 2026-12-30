import type { IconName } from '@/components/icon/icons';
import type { SquadRow } from '@/hooks/usePoolDetails';
import type { useI18n } from '@/lib/i18n';
import { squadOutcome } from './squadLabels';

type Translate = ReturnType<typeof useI18n>['t'];
type Look = { icon: IconName; color: string };
export type SquadStatus = Pick<SquadRow, 'state' | 'outcome' | 'escalated'>;

const looks = {
  done: { icon: 'checkbox-circle', color: 'text-status-success' },
  partial: { icon: 'checkbox-circle', color: 'text-muted-foreground' },
  fail: { icon: 'close-circle', color: 'text-status-error' },
  running: { icon: 'record-circle', color: 'text-status-info' },
  queued: { icon: 'checkbox-blank-circle', color: 'text-muted-foreground' },
  blocked: { icon: 'error-warning', color: 'text-status-warning' },
  cancelled: { icon: 'close-circle', color: 'text-muted-foreground' },
} satisfies Record<string, Look>;

export function squadLook({ state, outcome }: SquadStatus): Look {
  if (state !== 'done') return looks[state];
  return outcome === 'fail' || outcome === 'partial' || outcome === 'blocked' ? looks[outcome] : looks.done;
}

export function squadStatusText({ state, outcome, escalated }: SquadStatus, t: Translate, status: (state: string) => string) {
  if (state === 'blocked' && escalated) return t('chat.leadDigest.track.needsLead');
  return state === 'done' && outcome ? squadOutcome(outcome, t) : status(state);
}
