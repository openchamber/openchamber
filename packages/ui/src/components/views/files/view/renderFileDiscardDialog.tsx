import { Button } from '@/components/ui/button';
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
              variant="outline"
              onClick={() => void (closingDrafts ? saveDraftsAndClose() : saveAndContinue())}
              disabled={closingDrafts ? savingDrafts : isSaving}
              className="border-[var(--status-success-border)] bg-[var(--status-success-background)] text-[var(--status-success)] hover:bg-[var(--status-success)]/20"
            >
              {t('filesView.unsaved.saveChanges')}
            </Button>
            <Button variant="destructive" onClick={closingDrafts ? discardDraftsAndClose : discardAndContinue}>{t('filesView.unsaved.discard')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

  );
}
