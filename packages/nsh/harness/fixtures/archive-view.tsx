import { signal, Text, View } from "nsh";
import type { Accessor } from "nsh";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import type { MatchRange } from "@/lib/search/matchSegments";

import { currentIntlLocale } from "../../src/lib/i18n";
import { dateToLocaleDateString } from "../../src/lib/i18n/intl";
import { ArchiveSessionsView } from "../../src/ui/archive-view";
import type { ArchiveBucket, ArchiveSearchRequest, ArchiveConversationSearch, ArchiveSessionsStatus } from "../../src/ui/archive-view";
import { ARCHIVE_VIEW_PROJECT, archiveScenarios, archiveSearchExample, archiveViewSessions, archiveViewStates } from "../../src/ui/archive-view.states";
import type { ArchiveScenario } from "../../src/ui/archive-view.states";
import { matchSegments } from "../../src/ui/match-highlight/match-highlight.states";
import { probe } from "../probe";

const sortedSessions = [...archiveViewSessions].sort((a, b) => (b.time?.archived ?? 0) - (a.time?.archived ?? 0));

const buckets: ArchiveBucket[] = [
  {
    key: ARCHIVE_VIEW_PROJECT.path,
    kind: "project",
    label: ARCHIVE_VIEW_PROJECT.label,
    directory: ARCHIVE_VIEW_PROJECT.path,
    projectId: "workspace",
    sessions: sortedSessions,
  },
];

const formatDate = (time: number) =>
  dateToLocaleDateString(new Date(time), currentIntlLocale(), { month: "short", day: "numeric", year: "numeric" }).replace(",", "");

const labelOf = (directory: string) => directory.split("/").filter(Boolean).pop() ?? directory;

function searchFixture({ text, scope, sessions }: ArchiveSearchRequest): ArchiveConversationSearch {
  const example = archiveSearchExample;
  const content = scope !== "titles" && scope !== "assistant" && scope !== "reasoning" && text === example.query;
  const results = sessions.flatMap<ConversationResult>((session) => {
    const start = session.title.toLowerCase().indexOf(text);
    const foundInMessage = content && session.id === example.sessionId;
    if (!foundInMessage && session.id !== text && start < 0) return [];
    const range: MatchRange = [start, start + text.length];
    return [{
      sessionId: session.id,
      title: session.title,
      titleRanges: start < 0 ? [] : [range],
      directory: session.directory,
      archived: true,
      updatedAt: session.time.archived ?? null,
      metadata: null,
      excerpt: foundInMessage ? { messageId: example.messageId, role: "user", snippet: example.excerpt, createdAt: 1 } : null,
      moreMatches: foundInMessage ? 1 : 0,
    }];
  });
  return {
    results,
    totalCount: results.length,
    contentStatus: scope === "titles" ? { kind: "idle" } : { kind: "ready", indexing: null, lifecycleComplete: true, hasMore: false },
    failure: null,
    countForBucket: (bucket) => results.filter((result) => result.directory === bucket.directory).length,
    context: (result, mobile) => ({
      project: { id: "workspace", label: ARCHIVE_VIEW_PROJECT.label },
      folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null,
      extras: mobile || result.updatedAt === null ? [] : [{ key: "date", text: formatDate(result.updatedAt), dir: "auto", priority: "keep" }],
    }),
    excerptSegments: () => matchSegments(example.excerpt, [[2, 8]]),
    loadMore: () => undefined,
    expandedMatches: () => ({
      status: "ready",
      hits: [{
        id: example.nextMessageId,
        segments: matchSegments(example.followUp, [[9, 15]]),
      }],
      loadMore: () => undefined,
    }),
  };
}

const searchOf = (request: Accessor<ArchiveSearchRequest | null>) => () => {
  const current = request();
  return searchFixture(current ?? { text: "", scope: "everything", bucket: null, sessions: [] });
};

export function ArchiveSessionsViewFixture() {
  const scenario = signal<ArchiveScenario>("ready");
  const status = (): ArchiveSessionsStatus => {
    const current = scenario();
    return current === "empty" ? "ready" : current;
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row gap-3">
        {archiveScenarios.map((entry) => (
          <View testID={`archive-view-scenario-${entry}`} role="button" onPress={() => scenario.set(entry)}><Text>{entry}</Text></View>
        ))}
      </View>
      {archiveViewStates.map(({ id, layout, width, height, direction }) => (
        <View testID={`${id}-frame`} class="relative overflow-hidden" style={{ width, height, direction }}>
          <ArchiveSessionsView
            testID={id}
            layout={layout}
            onLeave={probe(`leave:${id}`)}
            sessions={scenario() === "ready" ? sortedSessions : []}
            buckets={scenario() === "ready" ? buckets : []}
            sessionsStatus={status()}
            labelOf={labelOf}
            conversationSearch={searchOf}
            openSessionLink={(sessionId, messageId) => probe(`link:${id}:${sessionId}:${messageId ?? "none"}`)()}
            requestDelete={(sessions) => probe(`delete:${id}:${sessions.map((session) => session.id).join(",")}`)()}
          />
        </View>
      ))}
    </View>
  );
}
