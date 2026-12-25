import { computed, host, signal, Text, View } from "nsh";
import { buildWorkingChangeGroups } from "@/components/views/git/workingChangeGroups";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import type { WorkingFocusRequest } from "@/components/views/git/useUnifiedGitPanel";

import { showLocale, translate } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { UnifiedWorkingChangesBody } from "../../src/ui/unified-working-changes-body";
import { firstPath, focusOnNested, nestedPath, nestedRoot, workingBodyState, workingRepositories, workingRoot } from "../../src/ui/unified-working-changes-body.states";
import { probe } from "../probe";

const noop = () => undefined;

export function UnifiedWorkingChangesBodyFixture() {
  const state = workingBodyState(String(host.params.state ?? ""));
  const ready = signal(!state.locale);
  const refreshed = signal(false);
  const expanded = signal(new Set<string>());
  const selected = signal<WorkingEntry | null>(null);
  const focusRequest = signal<WorkingFocusRequest | null>(null);
  const unreviewedOnly = signal(Boolean(state.reviewed || state.interactive === "focus"));
  const repos = computed(() => workingRepositories(state, refreshed()));
  const commitSlot = state.reviewed ? null : <Text testID="commit-slot">Commit changes</Text>;
  const emptySlot = <Text testID="empty-slot">No working changes</Text>;
  const directory = signal(workingRoot);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const groups = computed(() => {
    const label = refreshed() ? "new" : "old";
    return repos().flatMap((repo) => buildWorkingChangeGroups({
      repository: repo.directory, repositoryName: state.listed ? repo.label : undefined,
      unstaged: repo.files, staged: state.staged && repo.isRoot ? [{ path: "docs/staged.md", index: "M", working_dir: " " }] : [],
      reverting: { paths: new Set(state.reverting ? [firstPath] : []), everything: state.reverting ?? false },
      diffStats: repo.diffStats, t: translate,
      onMove: (path, files, action) => probe(`${action}:${label}:${path}:${files.join(",")}`)(),
      onRevertFile: (directory, file) => probe(`revert:${directory}:${file}`)(), onViewDiff: noop,
    }));
  });

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width ?? 540, height: 540, direction: state.locale ? "rtl" : "ltr" }}>
      {state.interactive === "refresh" ? <Button label="Refresh line counts" testID="refresh-fixture" onPress={() => refreshed.set(true)} /> : null}
      {state.interactive === "focus" ? <Button label="Open requested file" testID="focus-fixture" onPress={() => focusRequest.set(focusOnNested)} /> : null}
      {ready() ? (
        <UnifiedWorkingChangesBody
          testID="changes-body" scopeDirectory={workingRoot} projectRoot={workingRoot} visible isWide={state.wide ?? false}
          groups={groups()}
          repositories={state.listed ? {
            shown: repos(), clean: [], unread: [], incomplete: false, discoveryFailed: false,
            directories: repos().map((repo) => repo.directory), active: repos().find((repo) => repo.directory === directory()) ?? null,
            onActivate: (path: string) => { probe(`activate:${path}`)(); directory.set(path); }, onAction: noop, onRetry: noop, onRetryDiscovery: noop,
          } : null}
          activeRepository={directory()} diffStatsOf={(path) => repos().find((repo) => repo.directory === path)?.diffStats}
          hasPendingIndexMutation={state.pending ?? false}
          onRevertAll={(path, files) => probe(`revert-all:${path}:${files.join(",")}`)()} onRevertDirectory={noop}
          getLayoutForFile={() => "inline"} diffWrapLines={false} diffHideWhitespace={false} contentRevisionOf={() => 0}
          focusRequest={focusRequest()} focusResult={focusRequest() ? { kind: "found", nonce: focusOnNested.nonce, entry: { repository: nestedRoot, section: "unstaged", path: nestedPath } } : undefined}
          onFocusRequestExpired={noop} onWantRepository={(path) => probe(`want:${path}`)()}
          expandedKeys={expanded()}
          onToggleExpandedKey={(key, show) => {
            probe(`expanded:${refreshed() ? "new" : "old"}:${key}:${String(show)}`)();
            expanded.update((before) => {
              const next = new Set(before);
              if (show) next.add(key);
              else next.delete(key);
              return next;
            });
          }}
          selectedEntry={selected()}
          onSelectEntry={(entry) => { probe(`selected:${entry.repository}:${entry.path}`)(); selected.set(entry); }} onRevealEntry={noop}
          openingEditor={state.opening ? { repository: workingRoot, path: firstPath } : null}
          onOpenInEditor={(path, file, _data, staged) => probe(`editor:${path}:${file}:${String(staged)}`)()}
          commitSlot={commitSlot} emptySlot={emptySlot}
          isReviewed={(entry) => state.reviewed === "all" || (state.reviewed === "some" && entry.path !== firstPath && entry.path !== nestedPath) || (Boolean(focusRequest()) && entry.repository === nestedRoot)}
          onToggleReviewed={state.wide ? (entry) => probe(`review:${entry.repository}:${entry.path}`)() : undefined}
          unreviewedOnly={unreviewedOnly()} onChangeUnreviewedOnly={(value) => { probe(`filter:${String(value)}`)(); unreviewedOnly.set(value); }}
          linesOwed={state.lineCountsPending ? new Set([workingRoot]) : undefined}
          entryActions={(entry) => ({ cachedDiff: { original: "before", modified: entry.path, contextMode: "full" as const } })}
        />
      ) : null}
    </View>
  );
}
