import { machineGlyphs } from '@/lib/locations/machine-icons';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useReportedMachineSession } from '@/hooks/useReportedMachineSession';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import type { SessionSidebarRow } from '../sessionSidebarRowModel';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { openSessionOnMachine } from '@/lib/router/openSessionFromRoute';
import { cn } from '@/lib/utils';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { RowMarkTooltip } from './RowMarkTooltip';
import { sessionTreeRowPaddingLeft } from './sessionTreeGeometry';

type Props = {
  row: Extract<SessionSidebarRow, { kind: 'remote-session' }>;
  renderRow?: (row: SessionSidebarRow) => React.ReactNode;
  onOpened?: () => void;
};

export function RemoteSessionRow({ row, renderRow, onOpened }: Props): React.ReactNode {
  const { remote, depth } = row;
  const { t } = useI18n();
  const machine = useNodesStore(React.useCallback((state) => {
    if (!remote.serverId) return null;
    for (const node of state.nodes.values()) if (node.serverId === remote.serverId) return node;
    return null;
  }, [remote.serverId]));
  const cached = useReportedMachineSession(remote.id, machine?.id, Boolean(renderRow) && machine?.reach === 'online');
  const selected = useSessionUIStore((state) => machine !== null && state.currentSessionId === remote.id
    && nodeIdOfLocation(state.currentSessionDirectory) === machine.id);
  const machineName = machine?.name || remote.machineName;
  const reachable = machine?.reach === 'online';
  const title = cached?.title || remote.title;
  if (cached && renderRow) return renderRow({
    ...row, kind: 'session', node: { session: cached, children: [], worktree: null }, ownsWork: !cached.parentID,
    projectId: null, ownerProjectId: null, groupDirectory: resolveGlobalSessionDirectory(cached), ownerKey: null, selectionScopeKey: null,
    archived: Boolean(cached.time?.archived), renderContext: row.mixed ? 'mixed-compact' : 'project',
    secondaryMeta: { place: 'machine', machineName },
  });
  const machineLabel = t('sessions.sidebar.group.machineNamed', { machine: machineName });
  const status = reachable ? t('sessions.sidebar.machines.remoteOpen', { machine: machineName }) : t('sessions.sidebar.machines.remoteOffline', { machine: machineName });
  const open = (): void => {
    if (machine?.reach !== 'online') return;
    void openSessionOnMachine(remote.id, machine.id).then((opened) => { if (opened) onOpened?.(); });
  };

  return (
    <ContextMenu><ContextMenuTrigger render={<div />}
      role="button"
      tabIndex={0}
      aria-disabled={!reachable}
      aria-label={`${title}, ${status}`}
      title={status}
      style={{ paddingInlineStart: sessionTreeRowPaddingLeft(depth) }}
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        open();
      }}
      className={cn(
        'my-0.5 flex min-w-0 select-none items-center gap-1.5 rounded-md py-[5px] pe-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        reachable ? 'cursor-pointer hover:bg-interactive-hover/60' : 'cursor-default',
        selected && 'oc-selected text-interactive-selection-foreground',
      )}
    >
      <RowMarkTooltip label={machineLabel}>
        <span className="inline-flex size-3.5 flex-shrink-0 items-center justify-center text-muted-foreground">
          {row.underMachine ? null : <Icon name={machineGlyphs[machine?.icon ?? 'server']} className="h-3 w-3" aria-hidden={false} role="img" aria-label={machineLabel} />}
        </span>
      </RowMarkTooltip>
      <span dir="auto" className={cn('oc-ui-start-align min-w-0 flex-1 truncate typography-ui-label', reachable ? 'oc-title-rest' : 'text-muted-foreground')}>
        {title}
      </span>
      {reachable ? null : <span className="min-w-0 max-w-[45%] flex-shrink truncate typography-micro text-muted-foreground">{status}</span>}
    </ContextMenuTrigger>
    <ContextMenuContent>
      <div className="px-2 py-1 typography-meta text-muted-foreground">{status}</div>
      {(['sessions.sidebar.session.menu.rename', 'sessions.sidebar.session.menu.pin', 'sessions.sidebar.session.work.markDone', 'sessions.sidebar.bulkActions.archive', 'sessions.sidebar.bulkActions.delete'] as const)
        .map((key) => <ContextMenuItem key={key} disabled>{t(key)}</ContextMenuItem>)}
    </ContextMenuContent></ContextMenu>
  );
}
