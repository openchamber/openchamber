import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { openSessionOnMachine } from '@/lib/router/openSessionFromRoute';
import type { RemoteSessionRef } from '@/lib/sessionFolders/remoteSessions';
import { cn } from '@/lib/utils';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { sessionTreeRowPaddingLeft } from './sessionTreeGeometry';

type Props = {
  remote: RemoteSessionRef;
  depth: number;
  insideMachineCheckout?: boolean;
  onOpened?: () => void;
};

export function RemoteSessionRow({ remote, depth, insideMachineCheckout, onOpened }: Props): React.ReactNode {
  const { t } = useI18n();
  const machine = useNodesStore(React.useCallback((state) => {
    if (!remote.serverId) return null;
    for (const node of state.nodes.values()) if (node.serverId === remote.serverId) return node;
    return null;
  }, [remote.serverId]));
  const cachedTitle = useGlobalSessionsStore((state) => {
    const session = state.entityById.get(remote.id);
    return machine && session && nodeIdOfLocation(resolveGlobalSessionDirectory(session)) === machine.id ? session.title : null;
  });
  const selected = useSessionUIStore((state) => machine !== null && state.currentSessionId === remote.id
    && nodeIdOfLocation(state.currentSessionDirectory) === machine.id);
  const machineName = machine?.name || remote.machineName;
  const reachable = machine?.reach === 'online';
  const title = cachedTitle || remote.title;
  const status = reachable ? t('sessions.sidebar.machines.remoteOpen', { machine: machineName }) : t('sessions.sidebar.machines.remoteOffline', { machine: machineName });
  const open = (): void => {
    if (machine?.reach !== 'online') return;
    void openSessionOnMachine(remote.id, machine.id).then((opened) => { if (opened) onOpened?.(); });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={!reachable}
      aria-label={insideMachineCheckout ? title : `${title}, ${status}`}
      title={insideMachineCheckout ? undefined : status}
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
      <span className="inline-flex size-3.5 flex-shrink-0 items-center justify-center text-muted-foreground">
        {insideMachineCheckout ? null : <Icon name="computer" className="h-3 w-3" />}
      </span>
      <span dir="auto" className={cn('oc-ui-start-align min-w-0 flex-1 truncate typography-ui-label', reachable ? 'oc-title-rest' : 'text-muted-foreground')}>
        {title}
      </span>
      {insideMachineCheckout ? null : <span className="min-w-0 max-w-[45%] flex-shrink truncate typography-micro text-muted-foreground">
        {reachable ? machineName : status}
      </span>}
    </div>
  );
}
