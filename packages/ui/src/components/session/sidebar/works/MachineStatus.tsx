import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { useNodeMark, type NodeMark, type NodeReach } from '@/lib/locations/nodes-store';
import { cn } from '@/lib/utils';

const REACH_TEXT = {
  unreachable: 'sessions.sidebar.machines.reach.unreachable',
  needs_update: 'sessions.sidebar.machines.reach.needsUpdate',
  refused: 'sessions.sidebar.machines.reach.refused',
} satisfies Record<Exclude<NodeReach, 'online' | 'checking'>, I18nKey>;

type MachineLine = { tone: 'warning' | 'error'; text: string };

const useMachineStatusLines = (nodeId: string): MachineLine[] => {
  const { t } = useI18n();
  const mark: NodeMark | null = useNodeMark(nodeId);
  return React.useMemo(() => {
    if (!mark || mark.reach === 'checking') return [];
    const lines: MachineLine[] = [];
    if (mark.reach !== 'online') lines.push({ tone: mark.reach === 'refused' ? 'error' : 'warning', text: t(REACH_TEXT[mark.reach]) });
    else if (mark.state === 'stale') lines.push({ tone: 'warning', text: t('sessions.sidebar.machines.listStale') });
    return lines;
  }, [mark, t]);
};

const TONE_CLASS = {
  warning: 'text-[var(--status-warning)]',
  error: 'text-[var(--status-error)]',
} satisfies Record<MachineLine['tone'], string>;

export const MachineStatusMark: React.FC<{ nodeId: string }> = ({ nodeId }) => {
  const [line] = useMachineStatusLines(nodeId);
  if (!line) return null;
  return (
    <span className={cn('inline-flex flex-shrink-0 items-center', TONE_CLASS[line.tone])} aria-label={line.text} role="img">
      <Icon name={line.tone === 'error' ? 'error-warning' : 'alert'} className="h-3 w-3" />
    </span>
  );
};

export const MachineStatusLines: React.FC<{ nodeId: string }> = ({ nodeId }) => {
  const lines = useMachineStatusLines(nodeId);
  return lines.map((line) => (
    <div key={line.text} className={cn('flex min-w-0 items-center gap-1.5', TONE_CLASS[line.tone])}>
      <Icon name={line.tone === 'error' ? 'error-warning' : 'alert'} className="h-3 w-3 flex-shrink-0" />
      <span className="min-w-0">{line.text}</span>
    </div>
  ));
};
