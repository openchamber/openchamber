import { platform, Scroll, Text, View, windowSize } from "nsh";

import type { FileTreeEntry } from "@/components/layout/fileTreeMoveDrag";
import { normalizeFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";

export type FileTreeMoveDialogProps = {
  root: string;
  pendingMove: { source: FileTreeEntry; targetDirectory: string } | null;
  onCancel: () => void;
  onConfirm: () => void;
  targetDirectoryLabel?: string;
  testID?: string;
};

function normalizeDisplayPath(path: string) {
  const normalized = normalizeFilePath(path, { preserveWhitespace: true });
  return /^[/\\][A-Za-z]:[/\\]/.test(path) ? `/${normalized.replace(/\/$/, "")}` : normalized;
}

function destinationLabel(rootPath: string, targetPath: string) {
  const root = normalizeDisplayPath(rootPath);
  const target = normalizeDisplayPath(targetPath);
  if (target === root || target === ".") return root.split("/").filter(Boolean).at(-1) ?? root;
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return root && root !== "/" && target.startsWith(prefix) ? target.slice(prefix.length) : target;
}

export function FileTreeMoveDialog(props: FileTreeMoveDialogProps) {
  const confirmFileTreeMove = select(useUIStore, (state) => state.confirmFileTreeMove);
  const setConfirmFileTreeMove = (value: boolean) => useUIStore.getState().setConfirmFileTreeMove(value);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const neverAsk = () => t("sidebarFilesTree.dialog.move.neverAsk");
  const sheet = () => platform.idiom === "phone" && Math.min(windowSize().width, windowSize().height) < 600;
  const message = () => {
    const move = props.pendingMove;
    if (!move) return "";
    return t("sidebarFilesTree.dialog.move.description", {
      name: move.source.path.slice(move.source.path.lastIndexOf("/") + 1),
      folder: props.targetDirectoryLabel ?? destinationLabel(props.root, move.targetDirectory),
    });
  };

  return (
    <Dialog open={props.pendingMove !== null} onOpenChange={(open) => { if (!open) props.onCancel(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        layerStyle={{ direction: direction() }}
        showCloseButton={false}
        sheet={sheet()}
        class={sheet() ? "max-w-lg" : "max-w-sm"}
      >
        <Scroll class="min-h-0 shrink" contentClass="gap-5" focusable={false} zoomable={false}>
          <DialogHeader testID={id("header")}>
            <DialogTitle testID={id("title")}>{t("sidebarFilesTree.dialog.move.title")}</DialogTitle>
            <DialogDescription testID={id("description")}>{message()}</DialogDescription>
          </DialogHeader>
          <DialogFooter testID={id("footer")} class="w-full sm:items-center sm:justify-between">
            <View
              testID={id("preference")}
              class="flex-row cursor-pointer items-center gap-2 text-[12.5px] leading-[18px] text-muted-foreground"
              focusable={false}
              onPress={() => setConfirmFileTreeMove(!useUIStore.getState().confirmFileTreeMove)}
            >
              <Checkbox
                testID={id("checkbox")}
                checked={!confirmFileTreeMove()}
                onChange={(checked) => setConfirmFileTreeMove(!checked)}
                ariaLabel={neverAsk()}
              />
              <Text>{neverAsk()}</Text>
            </View>
            <View testID={id("actions")} class="flex-row items-center gap-2">
              <Button testID={id("cancel")} variant="ghost" onPress={() => props.onCancel()} label={t("sidebarFilesTree.dialog.cancel")} />
              <Button testID={id("confirm")} onPress={() => props.onConfirm()} label={t("sidebarFilesTree.dialog.move.confirm")} />
            </View>
          </DialogFooter>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}
