import { cleanup, effect, signal } from "nsh";
import type { Accessor } from "nsh";

import { t, template } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";

type Confirmation = {
  instanceId: string;
  messageKey: I18nKey;
  actionKey: I18nKey;
  resolve: (choice: boolean | null) => void;
};

type Options = {
  sheet?: boolean;
  testID?: string;
};

export function useSshConfirmation(instanceId: string | null | Accessor<string | null>, options: Options = {}) {
  const selected = instanceId instanceof Function ? instanceId : () => instanceId;
  const request = signal<Confirmation | null>(null);
  let pending: Confirmation | null = null;
  let disposed = false;

  const finish = (choice: boolean | null) => {
    const confirmation = pending;
    if (!confirmation) return;
    pending = null;
    request.set(null);
    confirmation.resolve(choice);
  };

  effect(() => {
    const current = selected();
    if (pending && pending.instanceId !== current) finish(null);
  });

  cleanup(() => {
    disposed = true;
    const confirmation = pending;
    pending = null;
    confirmation?.resolve(null);
  });

  const confirm = (
    messageKey: I18nKey,
    actionKey: I18nKey = "settings.common.actions.saveChanges",
  ): Promise<boolean | null> => {
    const current = selected();
    if (!current || disposed || pending) return Promise.resolve(null);
    return new Promise((resolve) => {
      const confirmation = { instanceId: current, messageKey, actionKey, resolve };
      pending = confirmation;
      request.set(confirmation);
    });
  };

  const settle = (choice: boolean) => finish(pending?.instanceId === selected() ? choice : null);
  const message = () => {
    const current = request();
    return current ? template(current.messageKey) : "";
  };
  const action = () => {
    const current = request();
    return current ? template(current.actionKey) : "";
  };
  const id = (part: string) => options.testID ? `${options.testID}-${part}` : undefined;
  const dialog = (
    <Dialog open={request() !== null} onOpenChange={(open) => {
      if (!open) settle(false);
    }}>
      <DialogContent testID={id("popup")} backdropTestID={id("backdrop")} sheet={options.sheet}>
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("settings.remoteInstances.page.title")}</DialogTitle>
          <DialogDescription testID={id("message")}>{message()}</DialogDescription>
        </DialogHeader>
        <DialogFooter testID={id("footer")}>
          <Button testID={id("cancel")} variant="outline" autoFocus label={t("settings.common.actions.cancel")} onPress={() => settle(false)} />
          <Button testID={id("action")} label={action()} onPress={() => settle(true)} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}
