import { View } from "nsh";

import { t } from "../../lib/i18n";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../ui/dialog/dialog";

export function RevertDialog(props: {
  open: boolean;
  reverting: boolean;
  onClose: () => void;
  onConfirm: () => void;
  testID?: string;
  confirmTestID?: string;
}) {
  return (
    <If when={props.open}>
      <Dialog open onOpenChange={(open) => { if (!open && !props.reverting) props.onClose(); }}>
        <DialogContent testID={props.testID}>
          <DialogHeader><DialogTitle>{t("chat.messageBody.actions.revertAria")}</DialogTitle></DialogHeader>
          <View class="flex-row justify-end gap-2">
            <Button variant="ghost" disabled={props.reverting} label={t("dialog.common.actions.cancel")} onPress={props.onClose} />
            <Button testID={props.confirmTestID} variant="destructive" disabled={props.reverting} label={t("chat.revertPopover.revert")} onPress={props.onConfirm} />
          </View>
        </DialogContent>
      </Dialog>
    </If>
  );
}
