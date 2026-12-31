import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';

type ConfirmRequest = {
  title: string;
  message: string;
  object?: string;
  action: string;
  decline?: string;
  destructive?: boolean;
};

function emphasizeObject(message: string, object: string | undefined): React.ReactNode {
  const at = object ? message.indexOf(object) : -1;
  if (!object || at < 0 || at !== message.lastIndexOf(object)) return message;
  return (
    <>
      {message.slice(0, at)}
      <strong className="font-medium text-foreground">{object}</strong>
      {message.slice(at + object.length)}
    </>
  );
}

export function useConfirmDialog() {
  const { t } = useI18n();
  const [request, setRequest] = React.useState<ConfirmRequest | null>(null);
  const pending = React.useRef<((choice: boolean | null) => void) | null>(null);

  React.useEffect(() => () => {
    const resolve = pending.current;
    pending.current = null;
    resolve?.(null);
  }, []);

  const settle = React.useCallback((choice: boolean | null) => {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(choice);
  }, []);

  const dismiss = React.useCallback(() => settle(null), [settle]);

  const choose = React.useCallback((next: ConfirmRequest): Promise<boolean | null> => {
    pending.current?.(null);
    return new Promise((resolve) => {
      pending.current = resolve;
      setRequest(next);
    });
  }, []);
  const confirm = React.useCallback(async (next: ConfirmRequest) => await choose(next) === true, [choose]);

  const dialog = (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) settle(null); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription className="whitespace-pre-line [overflow-wrap:anywhere]">{request ? emphasizeObject(request.message, request.object) : null}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" autoFocus onClick={() => settle(false)}>{request?.decline ?? t('dialog.common.actions.cancel')}</Button>
          <Button variant={request?.destructive ? 'destructive-confirm' : 'default'} onClick={() => settle(true)}>{request?.action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirm, choose, dismiss, dialog };
}
