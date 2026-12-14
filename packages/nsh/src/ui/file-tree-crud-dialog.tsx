import { platform, View, windowSize } from "nsh";
import type { FileTreeDialogData, FileTreeDialogType } from "@/components/layout/sidebarFilesTree/useFileTreeDialogs";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input, InputEscapeAction } from "./input/input";

export type FileTreeCrudDialogProps = {
  activeDialog: FileTreeDialogType | null;
  dialogData: FileTreeDialogData | null;
  inputValue: string;
  isSubmitting: boolean;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  testID?: string;
};

function description(dialog: FileTreeDialogType | null, data: FileTreeDialogData | null) {
  switch (dialog) {
    case "createFile":
    case "createFolder":
      return t(`sidebarFilesTree.dialog.${dialog}.description`, { path: data?.path ?? t("sidebarFilesTree.dialog.rootFallback") });
    case "rename":
    case "delete":
      return t(`sidebarFilesTree.dialog.${dialog}.description`, { name: data?.name ?? "" });
    case null:
      return "";
  }
}

export function FileTreeCrudDialog(props: FileTreeCrudDialogProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const deleting = () => props.activeDialog === "delete";
  const placeholder = () => t(props.activeDialog === "rename" ? "sidebarFilesTree.dialog.rename.placeholder" : "sidebarFilesTree.dialog.namePlaceholder");
  const close = () => props.onClose();
  const sheet = () => {
    if (platform.os !== "ios" && platform.os !== "android") return false;
    const { width, height } = windowSize();
    return Math.min(width, height) < 600;
  };

  return (
    <Dialog open={props.activeDialog !== null} onOpenChange={(open) => {
      if (!open) close();
    }}>
      <DialogContent testID={props.testID} backdropTestID={id("backdrop")} sheet={sheet()} layerStyle={{ direction: direction() }}>
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>
            {props.activeDialog === null ? "" : t(`sidebarFilesTree.dialog.${props.activeDialog}.title`)}
          </DialogTitle>
          <DialogDescription testID={id("description")}>{description(props.activeDialog, props.dialogData)}</DialogDescription>
        </DialogHeader>
        {deleting() ? null : (
          <View class="py-4">
            <InputEscapeAction.Provider value={close}>
              <Input
                testID={id("name")}
                value={props.inputValue}
                onChange={(value) => props.onInputChange(value)}
                placeholder={placeholder()}
                inputClass="md:text-[13.5px]"
                onSubmit={() => props.onSubmit()}
                autoFocus
              />
            </InputEscapeAction.Provider>
          </View>
        )}
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="outline"
            label={t("sidebarFilesTree.dialog.cancel")}
            disabled={props.isSubmitting}
            onPress={close}
          />
          <Button
            testID={id("submit")}
            variant={deleting() ? "destructive" : "default"}
            disabled={props.isSubmitting || (!deleting() && !props.inputValue.trim())}
            onPress={() => props.onSubmit()}
            class={props.isSubmitting ? "px-2.5" : undefined}
            label={props.isSubmitting ? undefined : t(deleting() ? "sidebarFilesTree.dialog.delete.confirm" : "sidebarFilesTree.dialog.confirm")}
          >
            {props.isSubmitting ? (
              <View testID={id("spinner")} class="size-4" accessibilityElementsHidden>
                <Icon name="loader-4" class="animate-spin" />
              </View>
            ) : null}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
