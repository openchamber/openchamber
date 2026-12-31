import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';

type PressHandler =
  | ((event: React.MouseEvent<HTMLButtonElement>) => void)
  | ((event: React.MouseEvent<HTMLButtonElement>) => Promise<void>);

interface Claim {
  delayedWork: Promise<void> | null;
  started: boolean;
}

type BusyButtonProps = Omit<React.ComponentProps<typeof Button>, 'onClick'> & {
  busy: boolean;
  pending?: boolean;
  onClick?: PressHandler;
};

const followBusy = (claim: Claim | null, busy: boolean): Claim | null => {
  if (!claim) return null;
  if (busy) return claim.started ? claim : { ...claim, started: true };
  return claim.started || !claim.delayedWork ? null : claim;
};

export const BusyButton: React.FC<BusyButtonProps> = ({ busy, pending, disabled, onClick, children, ...props }) => {
  const [storedClaim, setClaim] = React.useState<Claim | null>(null);
  const claim = followBusy(storedClaim, busy);
  if (claim !== storedClaim) setClaim(claim);
  const showsProgress = busy && (pending ?? claim !== null);

  return (
    <Button
      {...props}
      disabled={busy || disabled}
      aria-busy={showsProgress || undefined}
      onClick={(event) => {
        const work = onClick?.(event);
        const delayedWork = work instanceof Promise ? work : null;
        setClaim({ delayedWork, started: false });
        if (!delayedWork) return;
        const release = () => setClaim((current) => (current?.delayedWork === delayedWork ? null : current));
        void delayedWork.finally(release);
      }}
    >
      <ButtonFeedback state={showsProgress ? 'pending' : null}>{children}</ButtonFeedback>
    </Button>
  );
};
