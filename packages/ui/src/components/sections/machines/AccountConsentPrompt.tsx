import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
          <Button variant="outline" onClick={() => void answer(current.id, false)} disabled={answering !== null} aria-busy={answering === false}>
            <ButtonFeedback state={answering === false ? 'pending' : null}>{t('machineWork.consent.decline')}</ButtonFeedback>
          </Button>
          <Button onClick={() => void answer(current.id, true)} disabled={answering !== null} aria-busy={answering === true}>
            <ButtonFeedback state={answering === true ? 'pending' : null}>{t('machineWork.consent.allow')}</ButtonFeedback>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
