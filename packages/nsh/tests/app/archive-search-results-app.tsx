import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import type { ConversationResult } from "@/hooks/useConversationSearch";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ArchiveSearchResults } from "../../src/ui/archive-search-results";
import type { ArchiveConversationSearch, ArchiveMessageMatches } from "../../src/ui/archive-view";
import { Button } from "../../src/ui/button";

const result = (sessionId: string): ConversationResult => ({
  sessionId, title: sessionId, titleRanges: [], directory: "/work", archived: true, updatedAt: 1, metadata: null, excerpt: null, moreMatches: 1,
});
const reads = signal<readonly string[]>([]);
const expanded = signal<ReadonlySet<string>>(new Set());
const expandedMatches = (sessionId: string): ArchiveMessageMatches => {
  queueMicrotask(() => reads.update((all) => [...all, sessionId]));
  return { status: "ready", hits: [{ id: `msg-${sessionId}`, segments: [{ text: `hit in ${sessionId}`, match: false }] }], loadMore: () => undefined };
};
const searchNow = (): ArchiveConversationSearch => ({
  results: [result("a"), result("b")],
  totalCount: 2,
  contentStatus: { kind: "idle" },
  failure: null,
  countForBucket: () => 2,
  context: () => ({ project: null, folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null }),
  loadMore: () => undefined,
  expandedMatches,
});
const search = signal(searchNow());

bridgeI18n();
mount(() => (
  <View class="h-[500px] w-[600px] bg-background">
    {(["a", "b"] as const).map((id) => (
      <Button testID={`expand-${id}`} label={id} onPress={() => expanded.update((all) => new Set(all).add(id))} />
    ))}
    <Button testID="refresh" label="Refresh" onPress={() => search.set(searchNow())} />
    <Text testID="reads">{`reads:${reads().join(",")}`}</Text>
    <ArchiveSearchResults
      search={search()}
      visibleCount={10}
      mobile={false}
      expanded={expanded()}
      onExpand={() => undefined}
      restorable={() => false}
      onRestore={() => undefined}
      onOpen={() => undefined}
      part={(name) => name}
    />
  </View>
));
