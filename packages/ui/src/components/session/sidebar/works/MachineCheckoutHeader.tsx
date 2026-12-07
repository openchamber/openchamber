import { Icon } from '@/components/icon/Icon';
import { FileTreeChevron } from '@/components/views/files/FileTreeRowParts';
import { useI18n } from '@/lib/i18n';
import { useDirectoryOffline } from '@/lib/locations/liveness';
import { cn } from '@/lib/utils';
import type { SessionSidebarRow } from '../sessionSidebarRowModel';
import { CollapsedActivityIndicator } from '../sessions/collapsedActivityIndicator';
import { useCollapsedSessionActivityState } from '../sessions/collapsedActivityState';
import { MachineStatusMark } from './MachineStatus';

export function MachineCheckoutHeader({
  row, onToggle, mobile = false, indent,
}: {
  row: Extract<SessionSidebarRow, { kind: 'group-header' }>;
  onToggle: (key: string) => void;
  mobile?: boolean;
  indent?: number;
}) {
  const { t } = useI18n();
  const offline = useDirectoryOffline(row.group.directory);
  const label = t(offline ? 'sessions.sidebar.machines.checkoutOffline' : 'sessions.sidebar.machines.checkout', { machine: row.group.label });
  const activity = useCollapsedSessionActivityState({ nodes: row.collapsedNodes ?? row.group.sessions, enabled: row.collapsed && !offline });
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-1 rounded-md pe-3 text-start text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-none',
        mobile ? 'min-h-11' : 'min-h-7 ps-2',
      )}
      style={indent === undefined ? undefined : { paddingInlineStart: indent, touchAction: 'manipulation' }}
      aria-expanded={!row.collapsed}
      onClick={() => onToggle(row.groupKey)}
    >
      <FileTreeChevron expanded={!row.collapsed} />
      <Icon name="computer" className="size-3 shrink-0" />
      <span className="min-w-0 truncate typography-ui-label" title={label}>{label}</span>
      {!offline && row.group.machine && <MachineStatusMark nodeId={row.group.machine.nodeId} />}
      {activity && <CollapsedActivityIndicator state={activity} />}
    </button>
  );
}
