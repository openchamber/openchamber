import { Icon } from '@/components/icon/Icon';
import { PendingRequestIcon } from '@/components/session/PendingRequestIcon';
import { cn } from '@/lib/utils';
import type { useSessionTurnActivity } from '@/sync/global-session-status';

const symbols = [
  'planet', 'rocket', 'leaf', 'compass-3', 'flask', 'camera', 'gamepad', 'heart',
  'sun', 'moon', 'fire', 'cup', 'book-open', 'lightbulb', 'star', 'plane',
  'robot-2', 'palette', 'puzzle', 'gift', 'cloud', 'trophy', 'quill-pen', 'music',
  'brush', 'flag', 'cpu', 'code-box', 'flashlight', 'bug', 'film', 'box-3',
  'timer', 'map-pin-2', 'graduation-cap', 'customer-service-2', 'database-2', 'key', 'pie-chart', 'hammer',
  'shield-star', 'terminal-box', 'global', 'sparkling-2',
] as const;
const colors = ['--syntax-keyword', '--syntax-string', '--syntax-number', '--syntax-function', '--syntax-type', '--syntax-operator'] as const;

export function SessionTabGlyph({ id, selected, activity, pending, label }: {
  id: string;
  selected: boolean;
  activity: ReturnType<typeof useSessionTurnActivity>;
  pending: 'permission' | 'form' | null;
  label?: string;
}) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  const symbol = symbols[hash % symbols.length];
  const color = colors[((hash ^ (hash >>> 16)) >>> 0) % colors.length];
  const colored = !pending && (selected || activity !== null);
  return (
    <span data-session-glyph={symbol} data-session-activity-indicator={!pending && activity === 'running' ? activity : undefined}
      aria-label={label} role={label ? 'img' : undefined} aria-hidden={!label || undefined}
      className={cn('inline-flex size-6 shrink-0 items-center justify-center', pending
        ? 'rounded-lg bg-[var(--status-warning-background)] text-[var(--status-warning-text)] [&>*]:size-5'
        : activity ? 'rounded-full border-2 border-[var(--status-info-text)]'
          : 'rounded-lg text-muted-foreground')}
      style={colored ? { color: `var(${color})`, backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)' } : undefined}>
      {pending ? <PendingRequestIcon kind={pending} /> : <Icon name={symbol} className="size-4" />}
    </span>
  );
}
