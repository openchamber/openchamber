import { computed, platform, Scroll, Text, View } from "nsh";

import type { renderFileDiscardDialog as reactRenderFileDiscardDialog } from "@/components/views/files/view/renderFileDiscardDialog";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";

type ReactProps = Parameters<typeof reactRenderFileDiscardDialog>[0];

type FileDiscardDialogProps = {
  closeState?: Partial<ReactProps["closeState"]>;
  draft?: Partial<ReactProps["draft"]>;
  fileClosing?: Partial<ReactProps["fileClosing"]> & { cancelCanvasAction?: () => void };
  t?: ReactProps["t"];
  testID?: string;
};

const fileName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

const SAVE_CLASS = "border-status-success-border bg-file-discard-save text-status-success hover:bg-file-discard-save-hover focus-visible:bg-file-discard-save-focus active:bg-file-discard-save-active";

export function renderFileDiscardDialog(props: FileDiscardDialogProps) {
  const confirmDiscardOpen = () => props.closeState?.confirmDiscardOpen ?? false;
  const pendingClose = () => props.fileClosing?.askedDraftClose ?? null;
  const closingDrafts = computed(() => !confirmDiscardOpen() && pendingClose() !== null);
  const cancelCanvas = computed(() => confirmDiscardOpen() ? props.fileClosing?.cancelCanvasAction : undefined);
  const paths = () => pendingClose()?.paths ?? [];
  const saveDisabled = () => (closingDrafts() ? props.fileClosing?.savingDrafts : props.draft?.isSaving) ?? false;
  const translate = () => props.t ?? t;
  const title = () => translate()("filesView.unsaved.title");
  const description = () => translate()("filesView.unsaved.description");
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const sheet = platform.idiom === "phone";

  return (
    <Dialog open={confirmDiscardOpen() || closingDrafts()}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        accessibilityLabel={title()}
        accessibilityDescription={description()}
        showCloseButton={false}
        closeOnEscape={false}
        closeOnBackdropPress={false}
        onCancel={() => {
          const cancel = cancelCanvas();
          if (!cancel) {
            if (confirmDiscardOpen()) props.closeState?.setConfirmDiscardOpen?.(true);
          } else if (!saveDisabled()) cancel();
        }}
        sheet={sheet}
        class={sheet ? "max-w-lg" : "max-w-md"}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{title()}</DialogTitle>
          <DialogDescription testID={id("description")}>{description()}</DialogDescription>
        </DialogHeader>
        {closingDrafts() ? (
          <View testID={id("paths")} role="list" class="min-h-0 shrink text-foreground" style={{ height: paths().length * 20 }}>
            <Scroll class="flex-1">
              <View web={{ element: "ul" }}>
                {paths().map((path, index) => (
                  <View
                    testID={id(`path-${index + 1}`)}
                    web={{ element: "li" }}
                    tooltip={<Text>{path}</Text>}
                    role="text"
                    accessibilityLabel={fileName(path)}
                    accessibilityDescription={path}
                  >
                    <Text class="truncate text-start text-[13.5px] leading-[20px]">{fileName(path)}</Text>
                  </View>
                ))}
              </View>
            </Scroll>
          </View>
        ) : null}
        <DialogFooter testID={id("footer")}>
          {cancelCanvas() ? (
            <Button testID={id("cancel")} variant="ghost" disabled={saveDisabled()}
              label={translate()("dialog.common.actions.cancel")} onPress={() => cancelCanvas()?.()} />
          ) : null}
          <Button
            testID={id("save")}
            variant="outline"
            class={SAVE_CLASS}
            label={translate()("filesView.unsaved.saveChanges")}
            disabled={saveDisabled()}
            onPress={() => void (closingDrafts() ? props.fileClosing?.saveDraftsAndClose?.() : props.fileClosing?.saveAndContinue?.())}
          />
          <Button
            testID={id("discard")}
            variant="destructive"
            class="focus-visible:bg-file-discard-discard-focus"
            label={translate()("filesView.unsaved.discard")}
            disabled={cancelCanvas() !== undefined && saveDisabled()}
            onPress={() => {
              if (closingDrafts()) props.fileClosing?.discardDraftsAndClose?.();
              else props.fileClosing?.discardAndContinue?.();
            }}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
