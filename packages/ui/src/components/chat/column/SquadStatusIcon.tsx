import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { squadLook, type SquadStatus } from './squadStatus';

export function SquadStatusIcon({ className, task }: { task: SquadStatus; className?: string }) {
  const { icon, color } = squadLook(task);
  return <Icon name={icon} aria-hidden className={cn('size-3.5 shrink-0', color, className)} />;
}
