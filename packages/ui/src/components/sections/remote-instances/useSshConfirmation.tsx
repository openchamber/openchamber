import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n, type I18nKey } from '@/lib/i18n';

type Confirmation = {
  messageKey: I18nKey;
  actionKey: I18nKey;
  destructive: boolean;
};

export function useSshConfirmation(instanceId: string | null) {
  const { t } = useI18n();
  const [request, setRequest] = React.useState<Confirmation | null>(null);
  const pending = React.useRef<((choice: boolean | null) => void) | null>(null);
  const activeInstance = React.useRef<string | null>(null);

  React.useEffect(() => {
    activeInstance.current = instanceId;
    setRequest(null);
    return () => {
      activeInstance.current = null;
      const resolve = pending.current;
      pending.current = null;
      resolve?.(null);
    };
  }, [instanceId]);

  const confirm = React.useCallback((
    messageKey: I18nKey,
    actionKey: I18nKey = 'settings.common.actions.saveChanges',
    destructive = false,
  ): Promise<boolean | null> => {
    if (!instanceId || activeInstance.current !== instanceId || pending.current) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      pending.current = resolve;
      setRequest({ messageKey, actionKey, destructive });
    });
  }, [instanceId]);

  const settle = React.useCallback((choice: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(choice);
  }, []);

  const dialog = (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) settle(false); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('settings.remoteInstances.page.title')}</DialogTitle>
          <DialogDescription>{request ? t(request.messageKey) : null}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" autoFocus onClick={() => settle(false)}>
            {t('settings.common.actions.cancel')}
          </Button>
          <Button variant={request?.destructive ? 'destructive-confirm' : 'default'} onClick={() => settle(true)}>
            {request ? t(request.actionKey) : null}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}
