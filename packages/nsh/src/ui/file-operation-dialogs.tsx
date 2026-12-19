import { computed, effect, keymap, platform, signal, View } from "nsh";
import type { InputRef } from "nsh";
import type { FormEvent } from "react";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import type { DialogContentProps } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";

export type DialogsProps = {
  activeDialog: "createFile" | "createFolder" | "rename" | "delete" | null;
  dialogData: { path: string; name?: string; type?: "file" | "directory" } | null;
  dialogInputValue: string;
  onDialogInputChange: (value: string) => void;
  isDialogSubmitting: boolean;
  onDialogSubmit: (e?: FormEvent) => Promise<void>;
  onClose: () => void;
  inputRef?: { current: InputRef | null };
  testID?: string;
  layerStyle?: DialogContentProps["layerStyle"];
  backdropClass?: string;
};

function description(dialog: DialogsProps["activeDialog"], data: DialogsProps["dialogData"]) {
  switch (dialog) {
    case "createFile":
      return t("filesView.dialog.createFile.description", { path: data?.path ?? t("filesView.dialog.rootFallback") });
    case "createFolder":
      return t("filesView.dialog.createFolder.description", { path: data?.path ?? t("filesView.dialog.rootFallback") });
    case "rename":
      return t("filesView.dialog.rename.description", { name: data?.name ?? "" });
    case "delete":
      return t("filesView.dialog.delete.description", { name: data?.name ?? "" });
    case null:
      return "";
  }
}

export function Dialogs(props: DialogsProps) {
  const deleting = () => props.activeDialog === "delete";
  const hasInput = computed(() => props.activeDialog !== null && !deleting());
  const inputFocused = signal(false);
  const submit = () => { void props.onDialogSubmit(); };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    if (hasInput() && inputFocused()) {
      return keymap.bind("enter", submit, { when: "always", forFocus: true, overFocused: true, repeat: true });
    }
  });

  return (
    <Dialog open={props.activeDialog !== null} onOpenChange={(open) => {
      if (!open) props.onClose();
    }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        layerStyle={props.layerStyle}
        backdropClass={props.backdropClass}
        sheet={platform.idiom === "phone"}
        autoFocus={deleting() ? true : undefined}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>
            {props.activeDialog ? t(`filesView.dialog.${props.activeDialog}.title`) : ""}
          </DialogTitle>
          <DialogDescription testID={id("description")}>
            {description(props.activeDialog, props.dialogData)}
          </DialogDescription>
        </DialogHeader>

        {hasInput() ? (
          <View class="py-4">
            <Input
              testID={id("input")}
              value={props.dialogInputValue}
              placeholder={props.activeDialog === "rename" ? t("filesView.dialog.rename.placeholder") : t("filesView.dialog.namePlaceholder")}
              onChange={props.onDialogInputChange}
              onSubmit={submit}
              onFocus={() => inputFocused.set(true)}
              onBlur={() => inputFocused.set(false)}
              autoFocus
              inputClass="md:text-[13.5px]"
            />
          </View>
        ) : null}

        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="outline"
            label={t("filesView.dialog.cancel")}
            onPress={props.onClose}
            disabled={props.isDialogSubmitting}
          />
          <Button
            testID={id("confirm")}
            variant={deleting() ? "destructive" : "default"}
            onPress={submit}
            disabled={props.isDialogSubmitting || (!deleting() && !props.dialogInputValue.trim())}
            label={props.isDialogSubmitting ? undefined : t(deleting() ? "filesView.dialog.delete.confirm" : "filesView.dialog.confirm")}
            class={props.isDialogSubmitting ? "px-2.5" : undefined}
          >
            {props.isDialogSubmitting ? (
              <View accessibilityElementsHidden>
                <Icon testID={id("spinner")} name="loader-4" class="animate-spin" />
              </View>
            ) : null}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
