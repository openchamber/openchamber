import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { ChangeStats } from "./change-row";
import { ChangedPathLabel } from "./changed-path-label";
import { FileTypeIcon } from "./file-type-icon";
import { ScrollableOverlay } from "./scrollable-overlay";

export type ComparisonFileListItem = { path: string; status: string; insertions: number; deletions: number; previousPath?: string };

export type MobileComparisonFileListProps = {
  files: ComparisonFileListItem[];
  onSelect: (path: string) => void;
  memoryKey: string | null;
  memoryReady: boolean;
  testID?: string;
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const statusLabel = (status: string) => {
  if (status === "A") return t("diffView.change.new");
  if (status === "D") return t("diffView.change.deleted");
  if (status === "R") return t("diffView.change.renamed");
  if (status === "C") return t("diffView.change.copied");
  return t("diffView.change.modified");
};

const statusColorClass = (status: string) => {
  if (status === "A") return "text-status-success";
  if (status === "D") return "text-status-error";
  if (status === "R" || status === "C") return "text-status-info";
  return "text-status-warning";
};

export function MobileComparisonFileList(props: MobileComparisonFileListProps) {
  return (
    <ScrollableOverlay
      testID={sub(props.testID, "scroll")}
      memoryKey={props.memoryKey}
      memoryReady={props.memoryReady}
      outerClass="h-full"
      class="px-2 py-1"
      useScrollShadow
      disableHorizontal
    >
      <View testID={props.testID} role="list" accessibilityLabel={t("gitView.changes.changedFilesAria")} class="flex-col">
        {props.files.map((file) => (
          <View
            testID={sub(props.testID, `row-${file.path}`)}
            role="button"
            focusable
            accessibilityLabel={`${statusLabel(file.status)} ${file.path}`}
            onPress={() => props.onSelect(file.path)}
            class="min-h-11 w-full flex-row items-center gap-2 rounded-md px-2 text-start active:bg-interactive-hover"
          >
            <Text
              class={`w-4 shrink-0 text-center text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold uppercase ${statusColorClass(file.status)}`}
              accessibilityLabel={statusLabel(file.status)}
            >
              {file.status}
            </Text>
            <FileTypeIcon filePath={file.path} class="size-3.5 shrink-0" />
            <ChangedPathLabel path={file.path} from={file.previousPath} nameFirst class="flex-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" />
            {file.insertions > 0 || file.deletions > 0 ? <ChangeStats insertions={file.insertions} deletions={file.deletions} hideZero /> : null}
          </View>
        ))}
      </View>
    </ScrollableOverlay>
  );
}
