import { effect, signal, untracked } from "nsh";
import type { InputRef } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Input } from "./input/input";

export type TerminalTabRenameDialogProps = {
  currentLabel: string | null;
  onRename: (label: string) => void;
  onClose: () => void;
  bottomSheet?: boolean;
  testID?: string;
};

export function TerminalTabRenameDialog(props: TerminalTabRenameDialogProps) {
  const value = signal(props.currentLabel ?? "");
  let field: InputRef | undefined;
  effect(() => {
    const label = props.currentLabel;
    if (label !== null) value.set(label);
  });

  const submit = (text: string) => {
    const label = text.trim();
    if (label) props.onRename(label);
    props.onClose();
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <Dialog
      open={props.currentLabel !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        closeTestID={id("close")}
        class={props.bottomSheet ? undefined : "max-w-sm"}
        sheet={props.bottomSheet}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("terminalView.tabs.renameDialog.title")}</DialogTitle>
        </DialogHeader>
        <Input
          testID={id("field")}
          autoFocus
          value={value()}
          inputRef={(node) => { field = node; }}
          onFocus={() => field?.setSelection(0, untracked(value).length)}
          onChange={value.set}
          onSubmit={submit}
          placeholder={t("terminalView.tabs.renameDialog.placeholder")}
          inputClass="text-[14px] md:text-[13.5px] md:leading-[20px]"
        />
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            size="sm"
            variant="ghost"
            onPress={() => props.onClose()}
            label={t("terminalView.tabs.renameDialog.cancel")}
          />
          <Button
            testID={id("save")}
            size="sm"
            onPress={() => submit(value())}
            disabled={!value().trim()}
            label={t("terminalView.tabs.renameDialog.save")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
