import React from 'react';
import { useLeadBoard } from '@/hooks/useLeadBoard';
import { waitingSessionIds } from '@/hooks/useNeedsYou';
import { useI18n } from '@/lib/i18n';
import type { SubagentRow } from '../work-status/useSubagentRows';
import { askingSessions, overviewWork, type BoardNeeds } from './overviewWork';
import type { Squad } from './squadLabels';

const NO_SQUADS: Squad[] = [];

export function useTeamWork({ sessionId, directory, digestAt, sent, active, pools = NO_SQUADS, needs, subagents }: {
  sessionId: string; directory: string; digestAt?: number; sent: number; active: boolean;
  pools?: Squad[]; needs: BoardNeeds; subagents?: SubagentRow[];
}) {
  const { t } = useI18n();
  const { asks, runs } = needs;
  const waiting = React.useMemo(() => waitingSessionIds(sessionId, { asks, runs }), [sessionId, asks, runs]);
  const board = useLeadBoard({ sessionId, directory, digestAt, sent, waiting, asking: askingSessions(needs), active });
  const work = React.useMemo(() => overviewWork(pools, board.data, needs, t, subagents), [pools, board.data, needs, t, subagents]);
  return { board, work };
}
