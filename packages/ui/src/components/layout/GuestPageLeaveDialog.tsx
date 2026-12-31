import React from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cancelGuestPageLeave, confirmGuestPageLeave, useGuestPageDirtyStore } from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import { useI18n } from '@/lib/i18n';
import { useBackLayerDismiss } from '@/hooks/useBackLayerDismiss';

export const GuestPageLeaveDialog: React.FC = () => {
  const { t } = useI18n();
  const pending = useGuestPageDirtyStore((state) => state.pendingLeave);
  const pageName = useGuestsStore((state) => {
    if (!pending) return '';
    const guest = state.guests.find((entry) => entry.id === pending.guestId);
    return guest?.pageTitle ?? guest?.name ?? pending.guestId;
  });
  const stayButtonRef = React.useRef<HTMLButtonElement | null>(null);

  useBackLayerDismiss(pending !== null, cancelGuestPageLeave);

  if (!pending) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancelGuestPageLeave();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={stayButtonRef}
        layerClassName="z-[60]"
        backdropProps={{ className: 'z-[60]' }}
        className="max-w-md"
        data-guest-page-leave-dialog=""
      >
        <DialogHeader>
          <DialogTitle>{t('guestPage.unsaved.title')}</DialogTitle>
          <DialogDescription>
            {t('guestPage.unsaved.description', { name: pageName })}
          </DialogDescription>
        </DialogHeader>
        {pending.reason ? (
          <p dir="auto" className="typography-meta break-words text-foreground">
            {pending.reason}
          </p>
        ) : null}
        <DialogFooter>
          <Button ref={stayButtonRef} type="button" variant="ghost" onClick={cancelGuestPageLeave}>
            {t('guestPage.unsaved.stay')}
          </Button>
          <Button type="button" variant="destructive-confirm" onClick={confirmGuestPageLeave}>
            {t('guestPage.unsaved.leave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
