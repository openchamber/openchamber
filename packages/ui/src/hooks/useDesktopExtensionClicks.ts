import React from 'react';
import { z } from 'zod';

import { canUseElectronDesktopIPC, invokeDesktop, isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import { GUEST_EXTENSION_ID } from '@/lib/guests/extension-id';
import { openExtensionFromLink } from '@/lib/guests/open-extension-from-link';
import { getRuntimeKey } from '@/lib/runtime-switch';

const extensionClickSchema = z.object({
  guestId: z.string().regex(GUEST_EXTENSION_ID),
  runtimeKey: z.string().min(1).optional(),
});

type ExtensionClick = z.infer<typeof extensionClickSchema>;

const isCurrentDesktopRuntime = (runtimeKey: string | undefined): boolean => (
  !runtimeKey || runtimeKey === getRuntimeKey() || (runtimeKey === 'local' && isDesktopLocalOriginActive())
);

const openClickedExtension = ({ guestId, runtimeKey }: ExtensionClick): void => {
  if (isCurrentDesktopRuntime(runtimeKey) || !canUseElectronDesktopIPC()) {
    void openExtensionFromLink(guestId);
    return;
  }
  void invokeDesktop('desktop_open_host_extension', { runtimeKey, guestId })
    .catch((error) => console.warn('[desktop] failed to open the extension on its host', error));
};

export const useDesktopExtensionClicks = (): void => {
  React.useEffect(() => {
    if (!isDesktopShell()) return undefined;
    const handler = (event: Event) => {
      const click = extensionClickSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (click.success) openClickedExtension(click.data);
    };
    const takeWaiting = () => {
      if (!canUseElectronDesktopIPC()) return;
      void invokeDesktop('desktop_take_pending_extension').then((pending) => {
        const click = extensionClickSchema.safeParse(pending);
        if (click.success) openClickedExtension(click.data);
      }, (error) => {
        console.warn('[desktop] failed to read the pending extension click', error);
      });
    };
    window.addEventListener('openchamber:open-extension', handler);
    window.addEventListener('openchamber:extension-waiting', takeWaiting);
    takeWaiting();
    return () => {
      window.removeEventListener('openchamber:open-extension', handler);
      window.removeEventListener('openchamber:extension-waiting', takeWaiting);
    };
  }, []);
};
