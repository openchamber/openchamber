import { cleanup, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";

import { fileTreeRowPaddingLeft } from "@/components/views/files/fileTreeRow";
import { t } from "../lib/i18n";
import { FileTreeIndentGuides } from "./file-tree-row-parts";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type FileTreeErrorRowProps = {
  depth: number;
  message: string;
  directory: string;
  onRefresh: (directory: string) => void;
  testID?: string;
  viewportWidth?: number;
};

export function FileTreeErrorRow(props: FileTreeErrorRowProps) {
  const label = () => t("sidebarFilesTree.actions.refreshTitle");
  const hint = () => t("contextTooltips.files.retryFolder");
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const reason = signal<"native" | "keyboard" | "long-press" | null>(null);
  const needsKeyboardHint = platform.os === "macos" || platform.os === "ios";
  let touchOrPen = platform.os === "ios" || platform.os === "android";
  let held = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(closeTimer);
    reason.set(null);
  };
  cleanup(() => clearTimeout(closeTimer));
  effect(() => reason() ? keymap.bind("escape", close) : undefined);

  return (
    <View
      testID={props.testID}
      class="sticky start-0 flex-row items-center gap-2 py-1 pe-2 text-muted-foreground antialiased"
      style={{ width: props.viewportWidth ?? "100%", paddingStart: Number.parseFloat(fileTreeRowPaddingLeft(props.depth)) }}
    >
      <FileTreeIndentGuides depth={props.depth} />
      <Text
        class="min-w-0 flex-1 truncate text-start text-[12.5px] leading-[18px] text-status-error"
        tooltip={props.message ? <Text>{props.message}</Text> : undefined}
      >
        {props.message}
      </Text>
      <View
        testID={part("retry")}
        role="button"
        accessibilityLabel={label()}
        class="h-6 shrink-0 flex-row items-center justify-center gap-1 rounded-[5px] px-1.5 whitespace-nowrap text-[12px] leading-[17px] font-medium text-btn-ghost-fg hover:bg-btn-ghost-bg-hover focus-visible:bg-btn-ghost-bg-hover"
        onPress={({ clickCount }) => {
          if (held && clickCount !== 0) return;
          close();
          props.onRefresh(props.directory);
        }}
        onPressDown={() => {
          held = false;
          if (reason() === "long-press") close();
        }}
        onFocus={needsKeyboardHint ? () => {
          if (inputModality() === "keyboard") reason.set("keyboard");
        } : undefined}
        onBlur={needsKeyboardHint ? () => {
          if (reason() === "keyboard") close();
        } : undefined}
        onTouchStart={({ pointerType }) => {
          touchOrPen = pointerType === "touch" || pointerType === "pen";
        }}
        delayLongPress={600}
        onLongPress={() => {
          if (touchOrPen) {
            clearTimeout(closeTimer);
            held = true;
            reason.set("long-press");
          }
        }}
        onPressUp={() => {
          if (reason() === "long-press") {
            clearTimeout(closeTimer);
            closeTimer = setTimeout(close, 1600);
          }
        }}
        tooltip={
          <TooltipContent
            testID={part("tooltip")}
            sideOffset={6}
            open={reason() !== null}
            onOpenChange={(open) => {
              if (reason() === null || reason() === "native") reason.set(open ? "native" : null);
            }}
          >
            <Text>{hint()}</Text>
          </TooltipContent>
        }
      >
        <Image src={icons.refresh} class="pointer-events-none size-4 shrink-0 tint-current" accessibilityElementsHidden />
        <Text>{label()}</Text>
      </View>
    </View>
  );
}
