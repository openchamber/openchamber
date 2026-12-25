import { View } from "nsh";

import { DiffCount } from "./diff-count/diff-count";

export {
  EMPTY_COMPARISON_DIFF,
  LARGE_PATCH_CHARS,
  comparisonResultDiffData,
  countPatchChangedLines,
  createComparisonDiffFromPatch,
  createComparisonDiffFromVersions,
  createTextDiffDataFromPatch,
  diffDataToFileDiff,
  findDataToFileDiff,
  findPayloadRevision,
  getFirstChangedModifiedLine,
  isFindRevealFor,
  isNewStatusFile,
  isStagedStatusFile,
  isWorkingStatusFile,
  keepSameDiff,
  patchShowsLine,
  toAbsolutePath,
  toNestedFileEntries,
  toWorkingFileEntry,
} from "@/components/views/diffView/diffData";

export const formatDiffTotals = (
  insertions?: number,
  deletions?: number,
  options?: { shrink?: boolean; className?: string },
) => {
  const added = insertions ?? 0;
  const removed = deletions ?? 0;
  if (!added && !removed) return null;
  const overflow = options?.shrink ? "min-w-0 overflow-hidden" : "shrink-0";
  return (
    <View class={`flex-row items-center gap-1 text-[12px] leading-[16px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] whitespace-nowrap ${overflow} ${options?.className ?? ""}`}>
      <DiffCount added={added} removed={removed} hideZero />
    </View>
  );
};
