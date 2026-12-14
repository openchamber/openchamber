import { cleanup, signal } from "nsh";
import type { JSX } from "nsh";

import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";

export type ConfirmRequest = {
  title: string;
  message: string;
  action: string;
  decline?: string;
  destructive?: boolean;
};

export type ConfirmDialogStrings = { cancel: string };

export type ConfirmDialog = {
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  dialog: JSX.Element;
};

export function useConfirmRequest(strings: ConfirmDialogStrings = { cancel: "Cancel" }, testID?: string): Pick<ConfirmDialog, "confirm"> & { renderDialog: () => JSX.Element } {
  const request = signal<ConfirmRequest | null>(null);
  let pending: ((choice: boolean) => void) | null = null;

  const settle = (choice: boolean) => {
    const resolve = pending;
    pending = null;
    request.set(null);
    resolve?.(choice);
  };

  cleanup(() => {
    const resolve = pending;
    pending = null;
    resolve?.(false);
  });

  const confirm = (next: ConfirmRequest): Promise<boolean> => {
    pending?.(false);
    return new Promise((resolve) => {
      pending = resolve;
      request.set(next);
    });
  };

  const id = (part: string) => (testID ? `${testID}-${part}` : undefined);
  const renderDialog = () => (
    <Dialog
      open={request() !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
    >
      <DialogContent testID={id("popup")} backdropTestID={id("backdrop")} class="max-w-md">
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{request()?.title ?? ""}</DialogTitle>
          <DialogDescription testID={id("message")}>{request()?.message ?? ""}</DialogDescription>
        </DialogHeader>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("decline")}
            size="sm"
            autoFocus
            variant="outline"
            label={request()?.decline ?? strings.cancel}
            onPress={() => settle(false)}
          />
          <Button
            testID={id("action")}
            size="sm"
            variant={request()?.destructive ? "destructive" : "default"}
            label={request()?.action ?? ""}
            onPress={() => settle(true)}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirm, renderDialog };
}

export function useConfirmDialog(strings?: ConfirmDialogStrings, testID?: string): ConfirmDialog {
  const { confirm, renderDialog } = useConfirmRequest(strings, testID);
  return { confirm, dialog: renderDialog() };
}
