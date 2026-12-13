import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type BulkItem = { key: string; title: string; reason: string };

export const BulkConfirmDialog: React.FC<{
  request: { title: string; description: string; action: string; items: BulkItem[]; leftOut: BulkItem[] } | null;
  onSettle: (confirmed: boolean) => void;
}> = ({ request, onSettle }) => {
  const { t } = useI18n();
  const [showLeftOut, setShowLeftOut] = React.useState(false);
  React.useEffect(() => {
    if (!request) setShowLeftOut(false);
  }, [request]);
  const itemLine = (item: BulkItem) => (
    <li key={item.key} className="flex min-w-0 items-baseline gap-2 py-0.5">
      <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label text-foreground">{item.title}</span>
      <span className="shrink-0 typography-micro text-muted-foreground">{item.reason}</span>
    </li>
  );
  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) onSettle(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription>{request?.description}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay as="ul" outerClassName="max-h-64" disableHorizontal>{request?.items.map(itemLine)}</ScrollableOverlay>
        {request && request.leftOut.length > 0 ? (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setShowLeftOut((value) => !value)}
              aria-expanded={showLeftOut}
              className="flex items-center gap-1 self-start typography-micro text-muted-foreground hover:text-foreground"
            >
              <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', showLeftOut && 'rotate-90 rtl:-rotate-90')} />
              {t('overview.bulk.leftOut', { count: request.leftOut.length })}
            </button>
            {showLeftOut ? <ScrollableOverlay as="ul" outerClassName="max-h-40" disableHorizontal>{request.leftOut.map(itemLine)}</ScrollableOverlay> : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="outline" autoFocus onClick={() => onSettle(false)}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" onClick={() => onSettle(true)}>{request?.action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
