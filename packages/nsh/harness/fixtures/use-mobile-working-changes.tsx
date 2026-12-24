import { host, platform, Text, View } from "nsh";

import { buildWorkingChangeGroups, type WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";

import { showLocale } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { useHook } from "../../src/state/hooks/use-hook";
import { useMobileWorkingChanges, type GroupsArgs, type MobileGitOperations } from "../../src/ui/use-mobile-working-changes";
import {
  isStagedFixtureFile,
  isWorkingFixtureFile,
  USE_MOBILE_WORKING_CHANGES_UK,
  useMobileWorkingChangesStates,
  type UseMobileWorkingChangesFixtureState,
} from "../../src/ui/use-mobile-working-changes.states";
import { probe } from "../probe";

const groupsOf = (args: GroupsArgs): WorkingChangesGroup[] => args.repositories.flatMap((repository) => {
  const sorted = [...repository.files].sort((first, second) => first.path.localeCompare(second.path));
  return buildWorkingChangeGroups({
    repository: repository.directory,
    repositoryName: args.named ? repository.label : undefined,
    staged: sorted.filter(isStagedFixtureFile),
    unstaged: sorted.filter(isWorkingFixtureFile),
    reverting: args.revertingOf(repository.directory),
    diffStats: repository.diffStats,
    t: args.t,
    onMove: args.onMove,
    onRevertFile: args.onRevertFile,
    onViewDiff: args.onViewDiff,
  });
});

function fakeGit(id: string): MobileGitOperations {
  const fails = host.params.gitFails === "true";
  const step = (name: string, failure = fails) => {
    probe(name)();
    return failure ? Promise.reject(new Error("index.lock exists")) : Promise.resolve();
  };
  return {
    stageGitFile: (directory, path) => step(`${id}:stage:${directory}:${path}`),
    stageGitFiles: (directory, paths) => step(`${id}:stage:${directory}:${paths.join(",")}`),
    unstageGitFile: (directory, path) => step(`${id}:unstage:${directory}:${path}`),
    unstageGitFiles: (directory, paths) => step(`${id}:unstage:${directory}:${paths.join(",")}`),
    revertGitFile: (directory, path) => step(`${id}:revert:${directory}:${path}`, fails || (host.params.partialFails === "true" && path === "README.md")),
    refresh: (directory) => step(`${id}:refresh:${directory}`, false),
  };
}

function Changes(props: { state: UseMobileWorkingChangesFixtureState }) {
  const state = props.state;
  const git = fakeGit(state.id);
  const changes = useHook(() => useMobileWorkingChanges({
    repository: {
      ...state.repository,
      refresh: (directory) => probe(`${state.id}:retry:${directory}`)(),
      retryDiscovery: probe(`${state.id}:retryDiscovery`),
    },
    rootDirectory: state.rootDirectory,
    activeDirectory: state.activeDirectory,
    activeStatus: state.activeStatus,
    onOpenDiff: (directory, path, staged) => probe(`${state.id}:onOpenDiff:${directory}:${path}:${staged}`)(),
    onActivate: (directory) => probe(`${state.id}:onActivate:${directory}`)(),
    git,
    useRepositoryChangeGroups: groupsOf,
    testID: state.id,
  }));
  return () => {
    const value = changes();
    const rows = value.rowsFor(value.groups, null);
    const unstaged = value.groups.filter((group) => group.repository === state.activeDirectory && group.section === "unstaged").flatMap((group) => group.entries.map((entry) => entry.path));
    const summary = `${value.lists ? "lists" : "single"} · ${value.headerName ?? "-"} · ${value.revertIn === undefined ? "-" : value.revertIn?.label ?? "none"} · ${value.isRevertingAll ? "reverting" : "idle"} · ${value.describeResult(`${state.rootDirectory}/api`, "Done")}`;
    return (
      <View testID={state.id} class="gap-1">
        <Text testID={`${state.id}-summary`} accessibilityLabel={summary} class="text-[12px] leading-[17px] text-muted-foreground">
          {summary}
        </Text>
        {unstaged.length > 0 ? <View testID={`${state.id}-revert-all`} role="button" focusable accessibilityLabel={`Revert all ${unstaged.length}`} onPress={() => void value.revertAll(unstaged)} class="h-6 justify-center">
          <Text class="text-[12px] leading-[17px]">{`revert all ${unstaged.length}`}</Text>
        </View> : null}
        {value.groups.map((group, groupIndex) => (
          <View testID={`${state.id}-group-${groupIndex}`} class="gap-0.5">
            {(rows?.before.get(group.id) ?? []).map((row) => <View testID={`${state.id}-${row.key}`}>{row.node}</View>)}
            <Text class="text-[12px] leading-[17px] font-medium">{`${group.title} ${group.repositoryName ?? ""}`}</Text>
            {group.entries.map((entry, entryIndex) => (
              <View testID={`${state.id}-file-${groupIndex}-${entryIndex}`} class="h-6 flex-row items-center gap-2">
                <Text class="flex-1 text-[12px] leading-[17px]">{entry.path}</Text>
                <View testID={`${state.id}-file-${groupIndex}-${entryIndex}-action`} role="button" focusable accessibilityLabel={group.getActionLabel(entry.path)} onPress={() => group.onActionFile(entry.path)}>
                  <Text class="text-[12px] leading-[17px]">{group.actionSymbol}</Text>
                </View>
                <View testID={`${state.id}-file-${groupIndex}-${entryIndex}-view`} role="button" focusable accessibilityLabel={`view ${entry.path}`} onPress={() => group.onViewDiff(entry.path)}>
                  <Text class="text-[12px] leading-[17px]">diff</Text>
                </View>
                {group.showRevertActions !== false ? <View testID={`${state.id}-file-${groupIndex}-${entryIndex}-revert`} role="button" focusable accessibilityLabel={`revert ${entry.path}`} onPress={() => group.onRevertFile(entry.path)}>
                  <Text class="text-[12px] leading-[17px]">{group.reverting?.paths.has(entry.path) ? "…" : "revert"}</Text>
                </View> : null}
              </View>
            ))}
          </View>
        ))}
        {rows ? rows.after.map((row) => <View testID={`${state.id}-${row.key}`}>{row.node}</View>) : null}
      </View>
    );
  };
}

export function UseMobileWorkingChangesFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.unit === USE_MOBILE_WORKING_CHANGES_UK) void showLocale("uk");
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {useMobileWorkingChangesStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Changes state={state} />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
