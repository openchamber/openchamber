import { cn } from '@/lib/utils';

export function StableLabel({ value, variants, className }: { value: string; variants: readonly string[]; className?: string }) {
  return (
    <span className={cn('inline-grid min-w-0', className)}>
      {[...new Set([value, ...variants])].map((text) => (
        <span
          key={text}
          aria-hidden={text === value ? undefined : true}
          className={cn('min-w-0 truncate [grid-area:1/1]', text !== value && 'invisible')}
        >
          {text}
        </span>
      ))}
    </span>
  );
}
