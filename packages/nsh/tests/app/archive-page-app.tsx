import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { Session } from "@/lib/opencode/model";
import { useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { hideSessionsUntilSettled } from "@/sync/session-optimistic-edits";

import { ArchiveHost, ArchivePage } from "../../src/app/archive/archive-page";
import { Button } from "../../src/ui/button";
import { bridgeI18n } from "../../src/state/i18n-bridge";

const PROJECT = "/work/app";
const SPACE = "/spaces/lab";
const archives = [{
  id: "wt1", ref: "refs/archive/wt1", commit: "a", head: "a", path: "/work/trees/old", branch: "old-branch", branchExists: true,
  title: "Old worktree", archivedAt: 5, sessionIds: ["ses_tree"],
}];
const worktree = { archive: async () => archives[0], listArchives: async () => archives, restoreArchive: async () => null, deleteArchive: async () => null };
const git = { checkIsGitRepository: async () => true, worktree };
// SAFETY: the archive page reads only the worktree archive list of these APIs.
registerRuntimeAPIs({ git } as never);

const session = (id: string, title: string, directory: string, archived?: number, parentID?: string): Session => ({
  id, title, directory, parentID, projectID: "p1", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1, archived },
});
const ACTIVE = [session("ses_open", "Open parent", PROJECT)];
const ARCHIVED = [
  session("ses_plain", "Plain archived", PROJECT, 9),
  session("ses_tree", "Worktree chat", PROJECT, 8),
  session("ses_child", "Child of an open chat", PROJECT, 7, "ses_open"),
  session("ses_hidden", "Child of an archived chat", PROJECT, 6, "ses_plain"),
  session("ses_space", "Space chat", SPACE, 5),
];

useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }], activeProjectId: "p1" });
useSpaceArchivesStore.setState({ byDirectory: new Map([[SPACE, { spaceId: "space1", name: "Lab", directory: SPACE }]]) });
useUIStore.setState({ messageSearchEnabled: false });

const phone = signal(false);
let release = () => {};

bridgeI18n();
mount(() => (
  <View class="h-[700px] w-[1000px] flex-col bg-background">
    <View class="flex-row">
      <Button testID="load" label="Load" onPress={() => useGlobalSessionsStore.getState().applySnapshot(ACTIVE, ARCHIVED)} />
      <Button testID="fail" label="Fail" onPress={() => useGlobalSessionsStore.setState({ status: "error" })} />
      <Button testID="hide" label="Hide" onPress={() => { release = hideSessionsUntilSettled(["ses_plain"]); }} />
      <Button testID="release" label="Release" onPress={() => release()} />
      <Button testID="page" label="Page" onPress={() => useUIStore.setState({ isArchivePageOpen: true })} />
      <Button testID="phone" label="Phone" onPress={() => phone.set(true)} />
    </View>
    <View class="relative flex-1">
      <ArchivePage testID="archive" />
      {phone() ? <ArchiveHost testID="archive" layout="mobile" onLeave={() => phone.set(false)} /> : null}
    </View>
  </View>
));
