import { BusyButton } from '@/components/sections/BusyButton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';

interface ImportPatternDialogProps {
  host: string | null;
  destination: string;
  onDestinationChange: (value: string) => void;
  creating: boolean;
  createLabel: string;
  onCreate: () => void;
  onClose: () => void;
}

export function ImportPatternDialog({
  host,
  destination,
  onDestinationChange,
  creating,
  createLabel,
  onCreate,
  onClose,
}: ImportPatternDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open={Boolean(host)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('settings.remoteInstances.page.patternDialog.title')}</DialogTitle>
          <DialogDescription>
            {host
              ? t('settings.remoteInstances.page.patternDialog.descriptionWithHost', { host })
              : t('settings.remoteInstances.page.patternDialog.description')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate();
          }}
        >
          <Input
            value={destination}
            onChange={(event) => onDestinationChange(event.target.value)}
            placeholder={t('settings.remoteInstances.page.patternDialog.destinationPlaceholder')}
            autoFocus
          />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={creating}>
              {t('settings.common.actions.cancel')}
            </Button>
            <BusyButton type="submit" busy={creating} pending={creating}>
              {createLabel}
            </BusyButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
