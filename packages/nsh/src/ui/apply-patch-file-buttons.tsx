import { Text as NshText, View } from "nsh";

import type { Metadata } from "@/lib/opencode/model";

import { Button } from "./button";
import { cx } from "./class-names";
import { DiffCount } from "./diff-count/diff-count";
import { FileTypeIcon } from "./file-type-icon";
import { Text } from "./text";
import { Tooltip, TooltipContent } from "./tooltip";

export type ApplyPatchFileEntry = {
  file: Metadata;
  path: string;
  name: string;
  added: number | null;
  removed: number | null;
};

export type ApplyPatchFileButtonsProps = {
  animate?: boolean;
  currentDirectory?: string;
  metadata: Metadata | undefined;
  onFileClick?: (file: Metadata) => void;
  openDiffLabel: string;
  showFileIcons?: boolean;
  textClass?: string;
  fileEntries?: readonly ApplyPatchFileEntry[];
  testID?: string;
};

const DESCRIPTION = "text-tools-description";

export function ApplyPatchFileButtons(props: ApplyPatchFileButtonsProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const entries = props.fileEntries ?? [];
    if (entries.length <= 1) return null;
    const animate = props.animate ?? true;
    const showFileIcons = props.showFileIcons ?? true;
    return (
      <>
        {entries.map((entry, index) => {
          const hasPerFileDiff = entry.added !== null || entry.removed !== null;
          const onFileClick = props.onFileClick;
          const canOpen = Boolean(onFileClick) && entry.file.status !== "deleted" && entry.file.type !== "delete";
          const name = (
            <Text
              variant={animate ? "generate-effect" : "static"}
              class={cx("min-w-0 max-w-full truncate", !canOpen && DESCRIPTION, props.textClass)}
            >
              {entry.name}
            </Text>
          );
          const content = (
            <>
              {showFileIcons ? <FileTypeIcon filePath={entry.path} class={canOpen ? "size-4" : "size-3.5"} /> : null}
              {canOpen ? name : (
                <View class="min-w-0 shrink" tooltip={<TooltipContent><NshText>{entry.path}</NshText></TooltipContent>}>{name}</View>
              )}
              {hasPerFileDiff ? (
                <DiffCount added={entry.added ?? 0} removed={entry.removed ?? 0} class="text-[12.5px] leading-[18px]" />
              ) : null}
            </>
          );
          const actionLabel = `${props.openDiffLabel}: ${entry.path}`;
          return canOpen && onFileClick ? (
            <Tooltip content={<NshText>{actionLabel}</NshText>} triggerClass="min-w-0 max-w-full">
              <Button
                testID={part(`file-${index}`)}
                variant="ghost"
                size="xs"
                class={cx(
                  "min-w-0 max-w-full gap-1 font-normal tracking-normal",
                  "text-tools-description hover:bg-transparent hover:text-foreground focus-visible:text-foreground",
                  props.textClass,
                )}
                accessibilityLabel={actionLabel}
                onPress={() => onFileClick(entry.file)}
              >
                {content}
              </Button>
            </Tooltip>
          ) : (
            <View testID={part(`file-${index}`)} class={cx("min-w-0 max-w-full flex-row items-center gap-1", DESCRIPTION, props.textClass)}>
              {content}
            </View>
          );
        })}
      </>
    );
  };
}
