import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type NewWorktreeFooterProps = {
  error: string | null;
  progress: string | null;
  isMobile: boolean;
  isCreating: boolean;
  canCreate: boolean;
  onCancel: () => void;
  onCreate: () => void;
};

export function NewWorktreeFooter({ error, progress, isMobile, isCreating, canCreate, onCancel, onCreate }: NewWorktreeFooterProps) {
  const { t } = useI18n();
  return (
    <div className={cn('flex w-full gap-2', isMobile ? 'flex-col' : 'flex-row items-center')}>
      <p
        className={cn(
          'flex min-h-4 min-w-0 items-center gap-1.5 typography-micro',
          progress ? 'text-muted-foreground' : 'text-status-error',
          isMobile ? 'order-first w-full' : 'flex-1',
        )}
        title={error ?? progress ?? undefined}
      >
        {error ? <Icon name="error-warning" className="h-3.5 w-3.5 shrink-0" /> : null}
        <span className="truncate">{error ?? progress}</span>
      </p>
      <div className={cn('flex shrink-0 gap-2', isMobile && 'w-full')}>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={isCreating} className={cn(isMobile && 'flex-1')}>
          {t('session.newWorktree.actions.cancel')}
        </Button>
        <Button size="sm" onClick={onCreate} disabled={!canCreate || isCreating} aria-busy={isCreating} className={cn(isMobile && 'flex-1')}>
          <ButtonFeedback state={isCreating ? 'pending' : null}>{t('session.newWorktree.actions.createWorktree')}</ButtonFeedback>
        </Button>
      </div>
    </div>
  );
}
