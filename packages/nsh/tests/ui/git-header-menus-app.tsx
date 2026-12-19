import { cleanup, host, mount, signal, View } from "nsh";

import type { GitIdentityProfile, GitStatus } from "@/lib/api/types";

import { GitHeader } from "../../src/ui/git-header";
import type { GitHeaderProps } from "../../src/ui/git-header";
import { liveProps } from "../../src/ui/live-props";

// The Git header over a state object replaced whole, as the Git panel's is. On "arrive" comes
// a second identity, remote and branch, and a status with one more commit to push.
const noop = () => {};
const identity = (id: string, name: string): GitIdentityProfile => ({ id, name, userName: name, userEmail: `${id}@example.com` });
const status = (ahead: number): GitStatus => ({ current: "main", tracking: "origin/main", ahead, behind: 0, files: [], isClean: true });
const remote = (name: string) => ({ name, fetchUrl: `https://example.com/${name}.git`, pushUrl: `https://example.com/${name}.git` });

const state = (late: boolean): GitHeaderProps => ({
  testID: "header", directory: "/work/app", status: status(late ? 2 : 1), localBranches: late ? ["main", "late-branch"] : ["main"], remoteBranches: [],
  branchInfo: undefined, syncAction: null, remotes: late ? [remote("origin"), remote("late-remote")] : [remote("origin")],
  onFetch: noop, onPull: noop, onSync: noop, onPublish: noop, onChooseSyncTargets: noop, onRemoveRemote: noop, removingRemoteName: null,
  onCheckoutBranch: noop, onCreateBranch: async () => {}, activeIdentityProfile: identity("first", "First"),
  availableIdentities: late ? [identity("first", "First"), identity("late", "Late identity")] : [identity("first", "First")],
  onSelectIdentity: noop, isApplyingIdentity: false, isWorktreeMode: false, onOpenStashes: noop, onOpenUpdateBranch: late ? noop : undefined,
});

function App() {
  const current = signal(state(false));
  cleanup(host.on("arrive", () => { current.set(state(true)); }));
  return (
    <View class="flex-1 gap-4 p-4">
      <View class="w-[600px]"><GitHeader {...liveProps(current)} /></View>
    </View>
  );
}

mount(App);
