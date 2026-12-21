import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useAccountConsentRequest } from '@/hooks/useAccountConsentRequest';
import { useI18n } from '@/lib/i18n';

export function AccountConsentPrompt() {
  const { t } = useI18n();
  const { current, answering, failed, answer } = useAccountConsentRequest();
  if (!current) return null;

  return (
    <Dialog open>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('machineWork.consent.title')}</DialogTitle>
          <DialogDescription>
            {current.email
              ? t('machineWork.consent.body', { hub: current.hub, email: current.email })
              : t('machineWork.consent.bodyNoEmail', { hub: current.hub })}
          </DialogDescription>
        </DialogHeader>
        <div role="status" className="min-h-lh typography-meta text-destructive">
          {failed && <p>{t('machineWork.consent.failed')}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => void answer(current.id, false)} disabled={answering !== null}>
            {answering === false ? <Spinner aria-hidden /> : null}
            {t('machineWork.consent.decline')}
          </Button>
          <Button onClick={() => void answer(current.id, true)} disabled={answering !== null}>
            {answering === true ? <Spinner aria-hidden /> : null}
            {t('machineWork.consent.allow')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
