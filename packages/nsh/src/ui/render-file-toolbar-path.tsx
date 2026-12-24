import type { JSX } from "nsh";

import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { FilePathLabel } from "./file-path-label";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type FileToolbarClipboard = {
  copiedPath: boolean;
  copyPath: (announce: boolean) => Promise<void>;
};

export type FileToolbarKinds = {
  displaySelectedPath: string;
};

export type RenderFileToolbarPathArgs = {
  clipboard: FileToolbarClipboard;
  fileKinds: FileToolbarKinds;
  copyPathLabel: string;
  pathLabelCopies: boolean;
  showsPathLabel: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] text-muted-foreground";

export function renderFileToolbarPath(args: RenderFileToolbarPathArgs): JSX.Element {
  const { clipboard, fileKinds, copyPathLabel, pathLabelCopies, showsPathLabel } = args;
  if (!showsPathLabel) return null;
  if (!pathLabelCopies) return <FilePathLabel path={fileKinds.displaySelectedPath} className={META} />;
  return (
    <Tooltip side="bottom" sideOffset={6} triggerClass="min-w-0 flex-1" content={<TooltipLabelWithShortcut label={copyPathLabel} />}>
      <TooltipPressable
        testID={args.testID}
        role="button"
        accessibilityLabel={copyPathLabel}
        onPress={() => void clipboard.copyPath(false)}
        class={`group/path min-w-0 flex-1 flex-row items-center transition-colors hover:text-foreground focus-visible:text-foreground ${META}`}
      >
        <FilePathLabel
          path={fileKinds.displaySelectedPath}
          title={null}
          trailing={
            <Icon
              name={clipboard.copiedPath ? "check" : "file-copy"}
              class={cx(
                "size-3 shrink-0 transition-opacity",
                clipboard.copiedPath ? "text-status-success opacity-100" : "opacity-0 group-hover/path:opacity-100 group-focus-visible/path:opacity-100",
              )}
            />
          }
        />
      </TooltipPressable>
    </Tooltip>
  );
}
