import { Scroll, Text, View, windowSize } from "nsh";

import { Button } from "../button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../dialog/dialog";
import { HeapSnapshot } from "./heap-snapshot";
import type { HeapSnapshotProps } from "./heap-snapshot";
import type { HeapSnapshotState } from "./opencode-status.states";

export const statusDialogStrings = {
  title: "Diagnostic timeline",
  description: "Local events in time order. Private log text and remote sources are excluded.",
  download: "Download log",
  copy: "Copy",
  noData: "No data.",
  copiedTitle: "Copied",
  copiedDescription: "Diagnostic log copied to clipboard",
  copyFailed: "Failed to copy diagnostic log",
  collectFailed: "Failed to collect diagnostics",
};

export function diagnosticsFileName(at: Date) {
  return `openchamber-diagnostics-${at.toISOString().replace(/[:.]/g, "-")}.log`;
}

export type OpenCodeStatusDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  statusText: string;
  onCopy?: (text: string) => void;
  onDownload?: (text: string) => void;
  snapshot: HeapSnapshotState;
  onWriteSnapshot?: () => void;
  onRevealSnapshot?: HeapSnapshotProps["onReveal"];
  onCopySnapshotPath?: HeapSnapshotProps["onCopyPath"];
  desktopLocal?: boolean;
  testIDs?: { popup?: string; actions?: string; copy?: string; download?: string; log?: string; logText?: string; snapshot?: string };
};

export function OpenCodeStatusDialog(props: OpenCodeStatusDialogProps) {
  const empty = () => props.statusText.length === 0;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testIDs?.popup} class="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{statusDialogStrings.title}</DialogTitle>
          <DialogDescription>{statusDialogStrings.description}</DialogDescription>
        </DialogHeader>
        <View testID={props.testIDs?.actions} class="flex-row items-center justify-end gap-2">
          <Button
            testID={props.testIDs?.copy}
            variant="outline"
            label={statusDialogStrings.copy}
            disabled={empty()}
            onPress={() => props.onCopy?.(props.statusText)}
          />
          <Button
            testID={props.testIDs?.download}
            label={statusDialogStrings.download}
            disabled={empty()}
            onPress={() => props.onDownload?.(props.statusText)}
          />
        </View>
        <Scroll
          testID={props.testIDs?.log}
          class="shrink rounded-[9px] bg-surface-muted"
          style={{ maxHeight: windowSize().height * 0.6, direction: "ltr" }}
        >
          <View testID={props.testIDs?.logText} class="me-1.5 p-4">
            <Text class="select-text font-mono text-[12px] leading-[18px] text-foreground">
              {props.statusText || statusDialogStrings.noData}
            </Text>
          </View>
        </Scroll>
        <HeapSnapshot
          testID={props.testIDs?.snapshot}
          state={props.snapshot}
          desktopLocal={props.desktopLocal}
          onWrite={props.onWriteSnapshot}
          onReveal={props.onRevealSnapshot}
          onCopyPath={props.onCopySnapshotPath}
        />
      </DialogContent>
    </Dialog>
  );
}
