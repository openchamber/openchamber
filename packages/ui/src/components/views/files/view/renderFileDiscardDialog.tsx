import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type useFileClosing, type useFileCloseState } from './useFileClosing';
import { type useFileDraft } from './useFileSaving';
import { useI18n } from '@/lib/i18n';

const fileName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;

export function renderFileDiscardDialog({ closeState, draft, fileClosing, t }: {
  closeState: Pick<ReturnType<typeof useFileCloseState>, 'confirmDiscardOpen' | 'setConfirmDiscardOpen'>;
  draft: Pick<ReturnType<typeof useFileDraft>, 'isSaving'>;
  fileClosing: Pick<ReturnType<typeof useFileClosing>, 'askedDraftClose' | 'discardAndContinue' | 'discardDraftsAndClose' | 'saveAndContinue' | 'saveDraftsAndClose' | 'savingDrafts'>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { confirmDiscardOpen, setConfirmDiscardOpen } = closeState;
  const { isSaving } = draft;
  const { askedDraftClose, discardAndContinue, discardDraftsAndClose, saveAndContinue, saveDraftsAndClose, savingDrafts } = fileClosing;
  const closingDrafts = !confirmDiscardOpen && askedDraftClose !== null;
  return (
      <Dialog open={confirmDiscardOpen || closingDrafts} onOpenChange={(open) => {
        if (!open && confirmDiscardOpen) {
          setConfirmDiscardOpen(true);
        }
      }}>
        <DialogContent showCloseButton={false} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('filesView.unsaved.title')}</DialogTitle>
            <DialogDescription>
              {t('filesView.unsaved.description')}
            </DialogDescription>
          </DialogHeader>
          {closingDrafts ? (
            <ul className="typography-ui-label text-foreground">
              {askedDraftClose?.paths.map((path) => <li key={path} className="truncate" title={path}>{fileName(path)}</li>)}
            </ul>
          ) : null}
          <DialogFooter>
            <Button
              onClick={() => void (closingDrafts ? saveDraftsAndClose() : saveAndContinue())}
              disabled={closingDrafts ? savingDrafts : isSaving}
              aria-busy={closingDrafts ? savingDrafts : isSaving}
            >
              <ButtonFeedback state={(closingDrafts ? savingDrafts : isSaving) ? 'pending' : null}>{t('filesView.unsaved.saveChanges')}</ButtonFeedback>
            </Button>
            <Button variant="destructive-confirm" onClick={closingDrafts ? discardDraftsAndClose : discardAndContinue}>{t('filesView.unsaved.discard')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

  );
}
