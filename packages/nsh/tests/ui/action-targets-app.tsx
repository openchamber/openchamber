import "../../src/host/install";

import { cleanup, host, mount, signal, Text, View } from "nsh";

import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { GitLogEntry } from "@/lib/api/types";
import type { ProviderWithModelList } from "@/stores/config/types";
import * as changesTree from "@/components/views/git/changesTree";
import { useConfigStore } from "@/stores/useConfigStore";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ChangesPanel } from "../../src/ui/changes-panel";
import { DirtyBranchSwitchDialog } from "../../src/ui/dirty-branch-switch-dialog";
import { ReviewSubmitForm } from "../../src/ui/review-submit-button";
import { UnifiedReviewScopeView } from "../../src/ui/unified-review-scope-view";
import { useWholeFileComment } from "../../src/ui/use-whole-file-comment";
import { WalkthroughBlocker } from "../../src/ui/walkthrough-blocker";

// Each scene starts an action on "first", and "select" makes "second" the selection while the action waits: for its request,
// which "settle" answers, or for its confirmation. The log says which of the two the action reached.
const target = signal("first");
const log = signal<string[]>([]);
const held: (() => void)[] = [];
const wait = () => new Promise<void>((resolve) => { held.push(resolve); });
const note = (text: string) => log.update((before) => [...before, text]);
const noop = () => {};
const yes = () => Promise.resolve(true);

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.includes("/api/config/settings")) return nativeFetch(input, init);
  const body = init?.body ? String(init.body) : "{}";
  if (body !== "{}") await wait();
  return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
};

const providers: ProviderWithModelList[] = JSON.parse(JSON.stringify([{
  id: "opencode-go", name: "OpenCode Go", env: [], options: {}, source: "config",
  models: [{ id: "small", name: "Small model" }, { id: "other", name: "Other model" }],
}]));

const DirtySwitch = () => {
  const of = target();
  return (
    <DirtyBranchSwitchDialog testID="switch" open onOpenChange={noop} targetBranch={of} changedFileCount={1}
      onGenerateMessage={async () => { await wait(); return "message"; }}
      onCommitAndSwitch={async () => note(`commit ${of}`)} onRevertAndSwitch={async () => {}} />
  );
};

const reviewOf = (name: string): ChangeRequestReview => ({
  state: { viewerIsAuthor: false, headSha: "abc", truncated: false, threads: [], draft: { id: name, body: "", comments: [{ id: "c", path: "a.ts", side: "new", line: 1, startLine: null, body: "b", author: null }] } },
  readFailed: false, fileComments: false, canWrite: true, addComment: yes, updateComment: yes, deleteComment: yes, attachThread: noop, submit: yes,
  discard: async () => { note(`discard ${name}`); return true; },
});

const ENTRY: GitLogEntry = { hash: "abcdef1234567890", date: "2026-01-02T03:04:05Z", message: "Add a thing", refs: "", body: "", author_name: "Ada", author_email: "ada@example.com", filesChanged: 1, insertions: 1, deletions: 0, parents: [] };
const repository = signal("first");
const Commits = () => (
  <UnifiedReviewScopeView testID="review" visible isWide={false} rootDirectory="/work" effectiveDirectory={`/work/${repository()}`}
    repositoryOptions={undefined} onSelectRepository={undefined} activeDiffScope="commit" onScopeChange={noop} totalWorkingFileCount={0}
    onCopyCommitHash={noop} onCommitConflict={noop} onCommitActionSuccess={((name) => () => note(`refresh ${name}`))(repository())}
    rootIsGitRepo={false} nestedRepos={undefined}
    git={{ cherryPick: async (directory: string) => { note(`pick ${directory}`); await wait(); return { success: true, conflict: false }; } }}
    comparisons={{
      commitComparison: {
        commits: [ENTRY], selectedCommit: null, error: null, loading: false, hasMore: false, select: noop,
        refresh: ((name) => async () => note(`history ${name}`))(repository()),
      },
    }} />
);

const FileComment = () => {
  const review: ChangeRequestReview = { ...reviewOf("first"), fileComments: true, addComment: async (anchor) => { note(`comment ${anchor.path}`); await wait(); note("added"); return true; } };
  const comment = useWholeFileComment({ testID: "file", review, get fileLabel() { return `${target()}.ts`; } });
  return (
    <View class="flex-1">
      <Text testID="comment" role="button" onPress={comment.toggle}>Comment</Text>
      {() => comment.editor?.() ?? null}
    </View>
  );
};

const changed = (path: string) => ({ path, index: " ", working_dir: "M" });
const Changes = () => (
  <ChangesPanel testID="changes" alwaysTree changesTree={changesTree} diffStats={undefined} revertingPaths={new Set()} onRevertDirectory={async (paths) => { note(`revert ${paths.join(" ")}`); await wait(); note("reverted"); }}
    groups={[{
      id: "working", title: "Changes", entries: [changed("one/a.ts"), changed("one/b.ts"), changed("two/a.ts"), changed("two/b.ts")], statsScope: "working", actionSymbol: "+", actionAllLabel: "Stage all",
      getActionLabel: (path) => path, onActionFile: noop, onActionAll: noop, onViewDiff: noop, onRevertFile: noop,
    }]} />
);

const scenes = {
  comment: FileComment,
  changes: Changes,
  switch: DirtySwitch,
  review: () => <ReviewSubmitForm testID="form" review={reviewOf(target())} provider="github" onDone={noop} />,
  walkthrough: () => (
    <WalkthroughBlocker testID="blocker" reason="context-too-small" model={{ providerID: "opencode-go", modelID: "small" }} callableProviders={["opencode-go"]}
      onRetry={noop} onModelSaved={((name) => () => note(`generate ${name}`))(target())} />
  ),
  commits: Commits,
};

function App() {
  bridgeI18n();
  useConfigStore.setState({ providers, providersLoaded: true, isConnected: true, isInitialized: true });
  cleanup(host.on("select", () => { target.set("second"); repository.set("second"); }));
  cleanup(host.on("settle", () => { for (const resolve of held.splice(0)) resolve(); }));
  const name = host.params.scene;
  return (
    <View class="flex-1">
      <Text>{`held ${target()}`}</Text>
      <Text>{`log ${log().join(", ")}`}</Text>
      {name === "comment" ? <scenes.comment /> : name === "changes" ? <scenes.changes /> : name === "switch" ? <scenes.switch /> : name === "review" ? <scenes.review /> : name === "walkthrough" ? <scenes.walkthrough /> : <scenes.commits />}
    </View>
  );
}

mount(App);
