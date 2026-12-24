import React from 'react';

import { getGuestPopoverController, type GuestPopoverActivation } from '@/lib/guests/popovers';
import { useGuestBlockPopoverStore } from '@/lib/guests/block-popover';

type CloseReason = Parameters<GuestPopoverActivation['close']>[0];

export const useGuestBlockPopoverActivation = (anchor: HTMLElement, key: number, anchorLost: boolean) => {
  const activation = React.useMemo<GuestPopoverActivation>(() => ({
    id: `block-popover:${key}`,
    authorize: () => anchor.isConnected,
    close: (reason) => {
      useGuestBlockPopoverStore.getState().close(key);
      if (reason === 'escape' && anchor.isConnected) anchor.focus();
    },
  }), [anchor, key]);

  React.useLayoutEffect(() => {
    const controller = getGuestPopoverController(document);
    controller.claim(activation);
    return () => controller.release(activation);
  }, [activation]);

  const retire = React.useCallback((reason: CloseReason) => {
    const controller = getGuestPopoverController(document);
    if (controller.current() === activation) controller.retire(activation, reason);
    else activation.close(reason);
  }, [activation]);

  React.useEffect(() => {
    if (anchorLost) retire('anchor');
  }, [anchorLost, retire]);

  return { activation, retire };
};
