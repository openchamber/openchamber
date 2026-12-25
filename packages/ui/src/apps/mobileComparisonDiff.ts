import type { RangeEntryRules } from '@/components/views/branchDiffScope';
import { keepSameDiff } from '@/components/views/diffView/diffData';
import { fileDiffFromPatch, isBinaryPatch } from '@/lib/diff/patchFileDiff';
import type { ComparisonDiff, MobileDiffData } from './MobileDiffDetail';

export const mobileDiffFromPatch = (path: string, patch: string): MobileDiffData => {
  const isBinary = isBinaryPatch(patch);
  return { original: '', modified: '', isBinary, patch, fileDiff: isBinary ? undefined : fileDiffFromPatch(path, patch) };
};

export const MOBILE_COMPARISON_ENTRY_RULES: RangeEntryRules<ComparisonDiff> = {
  failed: (entry) => entry.status === 'error',
  same: (shown, next) => shown.status === 'ready' && next.status === 'ready' && keepSameDiff(shown.diff, next.diff) === shown.diff,
};
