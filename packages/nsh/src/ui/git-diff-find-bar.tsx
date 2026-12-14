import { computed } from "nsh";

import type { UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import { useKeybind } from "@/hooks/useKeybind";

import { focusedField } from "../host/focus";
import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { DiffFindBar } from "./diff-find-bar";
import { dialogOpen } from "./dialog/open-dialogs";

export type GitDiffFindBarProps = {
  find?: UseDiffFindResult;
  focusNonce: number;
  onOpen?: () => boolean;
  visible?: boolean;
  testID?: string;
};

export function GitDiffFindBar(props: GitDiffFindBarProps) {
  useHook(() => useKeybind("find_in_file", () => {
    if (props.visible === false || focusedField() || dialogOpen()) return false;
    return props.onOpen?.() ?? false;
  }));
  const isOpen = computed(() => props.visible !== false && props.find?.isOpen === true);
  return () => isOpen() ? (
    <DiffFindBar
      testID={props.testID}
      query={props.find?.query ?? ""}
      onQueryChange={(query: string) => props.find?.setQuery(query)}
      total={props.find?.matches.length ?? 0}
      currentIndex={props.find?.currentIndex ?? 0}
      isSearching={props.find?.isSearching ?? false}
      failedCount={props.find?.failedCount ?? 0}
      onNext={() => props.find?.next()}
      onPrevious={() => props.find?.previous()}
      onClose={() => props.find?.close()}
      focusNonce={props.focusNonce}
    />
  ) : null;
}
