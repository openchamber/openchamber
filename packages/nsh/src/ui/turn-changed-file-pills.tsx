import { signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { CHANGED_FILE_CHIP_LIMIT, getDisplayFileName } from "@/components/chat/message/body/changedFileChip";
import type { TurnChangedFile } from "@/components/chat/lib/turns/types";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { DiffCount } from "./diff-count/diff-count";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type TurnChangedFilePillsProps = {
  files?: TurnChangedFile[];
  turnId?: string;
  isLatestTurn: boolean;
  onOpenTurnDiff?: (request: { file: string; turnId?: string }) => void;
  testID?: string;
};

const CHIP = "max-w-full flex-row items-center gap-1.5 rounded-lg bg-oc-tile px-2 py-1 text-[12px] leading-[16px] text-muted-foreground";
const CHIP_HOVER = "group-hover:bg-tile-hover";
const BUTTON = "group h-8 max-w-full flex-row items-center rounded-lg focus-visible:ring-2 focus-visible:ring-interactive-focus-ring";
const SLOT = "h-8 max-w-full flex-row items-center";

const pathTip = (file: string) => <TooltipContent><Text>{file}</Text></TooltipContent>;

function ChipContent(props: { file: TurnChangedFile; interactive?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class={cx(CHIP, props.interactive && CHIP_HOVER)}>
      <FileTypeIcon filePath={props.file.file} class="h-3.5 w-3.5 shrink-0" />
      <Text class="min-w-0 max-w-52 shrink truncate text-foreground/80">{getDisplayFileName(props.file.file)}</Text>
      {props.file.additions !== undefined && props.file.deletions !== undefined ? (
        <DiffCount added={props.file.additions} removed={props.file.deletions} class="text-[12.5px] leading-[18px]" />
      ) : null}
    </View>
  );
}

function ChangedFileOverflow(props: { expanded: boolean; hiddenCount: number; onToggle: () => void; testID?: string }) {
  let toggle: ViewRef | null = null;
  const label = () => (props.expanded
    ? t("chat.changedFiles.actions.showFewer")
    : t("chat.changedFiles.actions.otherFiles", { count: props.hiddenCount }));
  return (
    <Tooltip closeOnLift content={<Text>{label()}</Text>}>
      <TooltipPressable
        ref={(node: ViewRef) => { toggle = node; }}
        testID={props.testID}
        role="button"
        focusable
        accessibilityLabel={label()}
        accessibilityState={{ expanded: props.expanded }}
        onPress={() => {
          const collapsing = props.expanded;
          props.onToggle();
          if (collapsing) toggle?.reveal({ vertical: "nearest", animated: false });
        }}
        class={BUTTON}
      >
        <View class={cx(CHIP, CHIP_HOVER)}>
          {props.expanded ? (
            <View class="h-[16px] flex-row items-center">
              <Icon name="arrow-up-s" class="h-3.5 w-3.5" />
            </View>
          ) : <Text>{`+${props.hiddenCount}`}</Text>}
        </View>
      </TooltipPressable>
    </Tooltip>
  );
}

export function TurnChangedFilePills(props: TurnChangedFilePillsProps) {
  const expanded = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const files = props.files;
    if (!files || files.length === 0) return null;
    const hiddenCount = files.length - CHANGED_FILE_CHIP_LIMIT;
    const visible = expanded() || hiddenCount <= 0 ? files : files.slice(0, CHANGED_FILE_CHIP_LIMIT);
    const interactive = props.isLatestTurn || Boolean(props.turnId);
    const turnId = props.isLatestTurn ? undefined : props.turnId;
    return (
      <>
        {visible.map((file, index) => (interactive && file.inTurnDiff !== false ? (
          <View
            testID={part(`file-${index}`)}
            role="button"
            focusable
            accessibilityLabel={t("chat.changedFiles.actions.openFileTitle", { path: file.file })}
            tooltip={pathTip(file.file)}
            onPress={() => props.onOpenTurnDiff?.({ file: file.file, turnId })}
            class={BUTTON}
          >
            <ChipContent testID={part(`file-${index}-chip`)} file={file} interactive />
          </View>
        ) : (
          <View testID={part(`file-${index}`)} class={SLOT} tooltip={pathTip(file.file)}>
            <ChipContent testID={part(`file-${index}-chip`)} file={file} />
          </View>
        )))}
        {hiddenCount > 0 ? (
          <ChangedFileOverflow
            testID={part("overflow")}
            expanded={expanded()}
            hiddenCount={hiddenCount}
            onToggle={() => expanded.set(!expanded())}
          />
        ) : null}
      </>
    );
  };
}
