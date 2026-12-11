import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import {
  getRevertIgnoredConfirmation,
  settleRevertIgnoredConfirmation,
  subscribeRevertIgnoredConfirmation,
} from '@/sync/revert-ignored-confirmation';

export const RevertIgnoredFoldersDialog = () => {
  const { t } = useI18n();
  const request = React.useSyncExternalStore(subscribeRevertIgnoredConfirmation, getRevertIgnoredConfirmation, getRevertIgnoredConfirmation);

  return (
    <Dialog open={Boolean(request)} onOpenChange={(open: boolean) => { if (!open) settleRevertIgnoredConfirmation(false); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('chat.revertIgnoredFolders.title')}</DialogTitle>
          <DialogDescription>{t('chat.revertIgnoredFolders.description')}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-40 overflow-y-auto rounded-lg bg-[var(--surface-muted)] px-3 py-2 text-[0.8125rem] leading-relaxed break-all text-[var(--surface-foreground)]">
          {request?.folders.map((folder) => <li key={folder}>{folder}</li>)}
        </ul>
        <DialogFooter>
          <Button variant="ghost" autoFocus onClick={() => settleRevertIgnoredConfirmation(false)}>
            {t('chat.revertIgnoredFolders.keep')}
          </Button>
          <Button variant="destructive" onClick={() => settleRevertIgnoredConfirmation(true)}>
            {t('chat.revertIgnoredFolders.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
