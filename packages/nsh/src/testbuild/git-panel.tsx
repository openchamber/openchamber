import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Routes } from "openchamber-native";
import { z } from "zod";

import type { GitRemote, GitStatus } from "@/lib/api/types";
import { buildWorkingChangeGroups } from "@/components/views/git/workingChangeGroups";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { workingEntryKey } from "@/components/views/git/workingEntry";

import { translate } from "../lib/i18n";
import { isStagedStatusFile, isWorkingStatusFile } from "../ui/diff-data";
import { GitView } from "../ui/git-view";
import type { GitViewState } from "../ui/git-view";

const UNREADABLE = "GIT_REPOSITORY_UNREADABLE";

const lineStats = z.record(z.string(), z.object({ insertions: z.number(), deletions: z.number() }));
const statusSchema = z.object({
  current: z.string(), tracking: z.string().nullable(), ahead: z.number(), behind: z.number(),
  files: z.array(z.object({ path: z.string(), index: z.string(), working_dir: z.string(), previousPath: z.string().optional() })),
  isClean: z.boolean(), unborn: z.boolean().optional(), aheadBase: z.string().nullable().optional(),
  upstreamComparison: z.object({ remote: z.string(), branch: z.string(), ahead: z.number(), behind: z.number() }).nullable().optional(),
  diffStats: z.object({ staged: lineStats, working: lineStats }).optional(),
  mergeInProgress: z.object({ head: z.string(), message: z.string() }).nullable().optional(),
  rebaseInProgress: z.object({ headName: z.string(), onto: z.string() }).nullable().optional(),
  attentionReason: z.enum(["merge", "rebase", "cherry-pick", "revert", "bisect"]).nullable().optional(),
});
const repositoryFlag = z.object({ isGitRepository: z.boolean().optional() });
const branchesSchema = z.object({
  all: z.array(z.string()),
  current: z.string(),
  branches: z.record(z.string(), z.object({ ahead: z.number().optional(), behind: z.number().optional() })),
});
const remotesSchema = z.array(z.object({ name: z.string(), fetchUrl: z.string(), pushUrl: z.string() }));
const errorSchema = z.object({ error: z.string(), code: z.string().nullable().optional() });
const endpointSchema = z.object({ displayUrl: z.string(), fingerprint: z.string() });
const bindingSchema = z.object({
  revision: z.number(),
  repository: z.object({
    repositoryId: z.string(),
    configRevision: z.string(),
    remotes: z.array(z.object({ name: z.string(), fetch: endpointSchema, push: endpointSchema })),
  }),
  binding: z.object({
    repositoryId: z.string(),
    revision: z.number(),
    remotes: z.array(z.object({
      name: z.string(),
      fetch: endpointSchema,
      push: endpointSchema,
      readiness: z.string(),
      mode: z.enum(["managed", "system", "anonymous"]),
    })),
  }).nullable(),
});
const operationSchema = z.object({
  operationId: z.string(),
  state: z.string(),
  error: z.object({ message: z.string() }).optional(),
});

type Branches = z.infer<typeof branchesSchema>;
type Loaded =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "unreadable"; message: string }
  | { kind: "not-repository" }
  | { kind: "ready"; status: GitStatus; branches: Branches | null; remotes: GitRemote[] };
type SyncAction = "fetch" | "pull" | null;

class RouteError extends Error {
  readonly code: string | null;

  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
  }
}

const noop = () => undefined;
const byPath = (first: { path: string }, second: { path: string }) => (first.path < second.path ? -1 : first.path > second.path ? 1 : 0);
const query = (directory: string) => `directory=${encodeURIComponent(directory)}`;

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  const headers = [{ name: "accept", value: "application/json" }];
  if (body !== undefined) headers.push({ name: "content-type", value: "application/json" });
  const bytes = body === undefined ? null : new TextEncoder().encode(JSON.stringify(body));
  const answer = await Routes.request(method, path, headers, bytes);
  const raw = Array.isArray(answer.body) ? Uint8Array.from(answer.body) : answer.body;
  const text = new TextDecoder().decode(raw);
  let parsed: unknown = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (answer.status < 200 || answer.status >= 300) {
    const error = errorSchema.safeParse(parsed);
    throw new RouteError(error.success ? error.data.code ?? null : null, error.success ? error.data.error : `${method} ${path.split("?")[0]} answered ${answer.status}`);
  }
  return parsed;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function readRepository(directory: string): Promise<Loaded> {
  const [statusRead, branchesRead, remotesRead] = await Promise.allSettled([
    call("GET", `/api/git/status?${query(directory)}`),
    call("GET", `/api/git/branches?${query(directory)}`),
    call("GET", `/api/git/remotes?${query(directory)}`),
  ]);
  if (statusRead.status === "rejected") {
    const error: unknown = statusRead.reason;
    if (error instanceof RouteError && error.code === UNREADABLE) return { kind: "unreadable", message: error.message };
    return { kind: "failed", message: messageOf(error) };
  }
  const flag = repositoryFlag.safeParse(statusRead.value);
  if (flag.success && flag.data.isGitRepository === false) return { kind: "not-repository" };
  const status: GitStatus = statusSchema.parse(statusRead.value);
  const branches = branchesRead.status === "fulfilled" ? branchesSchema.safeParse(branchesRead.value) : null;
  const remotes = remotesRead.status === "fulfilled" ? remotesSchema.safeParse(remotesRead.value) : null;
  return {
    kind: "ready",
    status,
    branches: branches?.success ? branches.data : null,
    remotes: remotes?.success ? remotes.data : [],
  };
}

async function runNetworkOperation(directory: string, action: "fetch" | "pull", remoteName: string, status: GitStatus): Promise<void> {
  const read = bindingSchema.parse(await call("GET", `/api/source-control/binding?${query(directory)}`));
  const observed = read.repository.remotes.find((remote) => remote.name === remoteName);
  const bound = read.binding
    ? read.binding.remotes.find((remote) => remote.name === remoteName)
    : observed ? { ...observed, readiness: "ready", mode: "system" as const } : undefined;
  if (!bound || !observed) throw new Error(`The remote ${remoteName} is not in this repository's binding`);
  if (bound.readiness !== "ready" || bound.fetch.fingerprint !== observed.fetch.fingerprint || bound.push.fingerprint !== observed.push.fingerprint) {
    throw new Error(`The remote ${remoteName} needs attention in the repository's source control settings`);
  }
  const repository = {
    directory,
    repositoryId: read.binding?.repositoryId ?? read.repository.repositoryId,
    bindingRevision: read.binding?.revision ?? read.revision,
    configRevision: read.repository.configRevision,
  };
  const remote = { name: bound.name, endpoint: { displayUrl: bound.fetch.displayUrl, fingerprint: bound.fetch.fingerprint } };
  let request: Record<string, unknown>;
  if (action === "fetch") {
    request = { operation: "fetch", fetchScope: "remote", ...repository, remote, transportMode: bound.mode };
  } else {
    const branch = status.current.trim();
    if (!branch || branch === "HEAD") throw new Error("Pull needs a checked out branch");
    const tracking = status.tracking?.trim() ?? "";
    const prefix = `${remoteName}/`;
    if (!tracking.startsWith(prefix) || tracking.length === prefix.length) throw new Error(`The current branch does not track a branch on ${remoteName}`);
    request = {
      operation: "pull", ...repository, remote,
      sourceRef: `refs/heads/${tracking.slice(prefix.length)}`,
      destinationRef: `refs/heads/${branch}`,
      transportMode: bound.mode,
    };
  }
  const plan = operationSchema.parse(await call("POST", "/api/git/network-operations", request));
  const done = operationSchema.parse(await call("POST", `/api/git/network-operations/${encodeURIComponent(plan.operationId)}/execute`));
  if (done.state !== "succeeded") throw new Error(done.error?.message ?? `The ${action} ended as ${done.state}`);
}

export function GitPanel(props: { directory: () => string }) {
  const loaded = signal<Loaded>({ kind: "loading" });
  const syncAction = signal<SyncAction>(null);
  const committing = signal(false);
  const indexBusy = signal(false);
  const reverting = signal<ReadonlySet<string>>(new Set());
  const revertingAll = signal(false);
  const commitMessage = signal("");
  const expanded = signal<Set<string>>(new Set());
  const selected = signal<WorkingEntry | null>(null);
  const notice = signal<string | null>(null);
  let generation = 0;

  const load = (directory: string, quiet: boolean) => {
    const mine = ++generation;
    if (!directory) {
      loaded.set({ kind: "loading" });
      return Promise.resolve();
    }
    if (!quiet) loaded.set({ kind: "loading" });
    return readRepository(directory)
      .catch((error: unknown): Loaded => ({ kind: "failed", message: messageOf(error) }))
      .then((next) => {
        if (mine === generation) loaded.set(next);
      });
  };

  effect(() => {
    const directory = props.directory();
    untracked(() => {
      notice.set(null);
      commitMessage.set("");
      expanded.set(new Set());
      selected.set(null);
      void load(directory, false);
    });
  });

  const act = async (work: (directory: string) => Promise<unknown>) => {
    const directory = untracked(props.directory);
    if (!directory) return;
    notice.set(null);
    try {
      await work(directory);
    } catch (error) {
      notice.set(messageOf(error));
    }
    if (directory === untracked(props.directory)) await load(directory, true);
  };

  const readyStatus = () => {
    const current = untracked(loaded);
    return current.kind === "ready" ? current.status : null;
  };

  const network = (action: "fetch" | "pull", remote: GitRemote) => {
    const status = readyStatus();
    if (!status || untracked(syncAction) !== null) return;
    syncAction.set(action);
    void act((directory) => runNetworkOperation(directory, action, remote.name, status)).finally(() => syncAction.set(null));
  };

  const checkout = (branch: string) => {
    const name = branch.replace(/^remotes\//, "");
    if (readyStatus()?.current === name) return;
    void act((directory) => call("POST", `/api/git/checkout?${query(directory)}`, { branch: name }));
  };

  const createBranch = async (name: string) => {
    const base = readyStatus()?.current || "HEAD";
    await act(async (directory) => {
      await call("POST", `/api/git/branches?${query(directory)}`, { name, startPoint: base });
      await call("POST", `/api/git/checkout?${query(directory)}`, { branch: name });
    });
  };

  const move = (paths: string[], direction: "stage" | "unstage") => {
    if (paths.length === 0) return;
    indexBusy.set(true);
    void act((directory) => call("POST", `/api/git/${direction}?${query(directory)}`, { paths })).finally(() => indexBusy.set(false));
  };

  const revert = (paths: string[], scope: "working" | "all") => {
    const unique = [...new Set(paths)];
    if (unique.length === 0) return Promise.resolve();
    reverting.update((current) => new Set([...current, ...unique]));
    return act(async (directory) => {
      const failed: string[] = [];
      for (const path of unique) {
        try {
          await call("POST", `/api/git/revert?${query(directory)}`, { path, scope });
        } catch (error) {
          failed.push(messageOf(error));
        }
      }
      if (failed.length > 0) throw new Error(failed.join("; "));
    }).finally(() => {
      reverting.update((current) => {
        const next = new Set(current);
        unique.forEach((path) => next.delete(path));
        return next;
      });
    });
  };

  const revertAll = (paths: string[]) => {
    revertingAll.set(true);
    return revert(paths, "all").finally(() => revertingAll.set(false));
  };

  const commit = () => {
    const message = untracked(commitMessage).trim();
    if (!message || untracked(committing)) return;
    committing.set(true);
    void act(async (directory) => {
      await call("POST", `/api/git/commit?${query(directory)}`, { message, addAll: false });
      commitMessage.set("");
    }).finally(() => committing.set(false));
  };

  const toggleExpanded = (key: string, show: boolean) => {
    expanded.update((current) => {
      const next = new Set(current);
      if (show) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const view = computed<GitViewState>(() => {
    const directory = props.directory();
    if (!directory) return { kind: "no-directory" };
    const current = loaded();
    if (current.kind === "failed") return { kind: "worktree-error", onRetry: () => void load(directory, false) };
    if (current.kind === "unreadable") return { kind: "unreadable", props: { directory, message: current.message } };
    if (current.kind !== "ready") return { kind: "checking" };
    const { status, branches, remotes } = current;
    const all = branches?.all ?? [];
    const localBranches = all.filter((name) => !name.startsWith("remotes/")).sort();
    const remoteBranches = all.filter((name) => name.startsWith("remotes/")).map((name) => name.replace(/^remotes\//, "")).sort();
    const sorted = [...status.files].sort(byPath);
    const staged = sorted.filter(isStagedStatusFile);
    const groups = buildWorkingChangeGroups({
      repository: directory,
      staged,
      unstaged: sorted.filter(isWorkingStatusFile),
      reverting: { paths: reverting(), everything: revertingAll() },
      diffStats: status.diffStats,
      t: translate,
      onMove: (_repository, paths, direction) => move(paths, direction),
      onRevertFile: (_repository, path) => void revert([path], "working"),
      onViewDiff: (path, isStaged, repository) => toggleExpanded(workingEntryKey({ repository, section: isStaged ? "staged" : "unstaged", path }), true),
    });
    return {
      kind: "ready",
      scope: {
        kind: "working",
        header: {
          directory,
          status,
          localBranches,
          remoteBranches,
          branchInfo: branches?.branches,
          syncAction: syncAction(),
          remotes,
          onFetch: (remote) => network("fetch", remote),
          onPull: (remote) => network("pull", remote),
          onSync: noop,
          onPublish: noop,
          onChooseSyncTargets: noop,
          onRemoveRemote: noop,
          removingRemoteName: null,
          onCheckoutBranch: checkout,
          onCreateBranch: createBranch,
          activeIdentityProfile: null,
          availableIdentities: [],
          onSelectIdentity: noop,
          isApplyingIdentity: false,
          isWorktreeMode: false,
        },
        workingChanges: status.files.length > 0 ? {
          scopeDirectory: directory,
          projectRoot: directory,
          isWide: false,
          groups,
          repositories: null,
          activeRepository: directory,
          diffStatsOf: () => status.diffStats,
          hasPendingIndexMutation: indexBusy(),
          onRevertAll: (_repository, paths) => revertAll(paths),
          onRevertDirectory: (_repository, paths) => revert(paths, "all"),
          getLayoutForFile: () => "inline",
          diffWrapLines: false,
          diffHideWhitespace: false,
          contentRevisionOf: () => 0,
          focusRequest: null,
          onFocusRequestExpired: noop,
          onWantRepository: noop,
          expandedKeys: expanded(),
          onToggleExpandedKey: toggleExpanded,
          selectedEntry: selected(),
          onSelectEntry: (entry) => selected.set(entry),
          onRevealEntry: noop,
          openingEditor: null,
          onOpenInEditor: noop,
        } : undefined,
        commit: {
          stagedCount: staged.length,
          commitMessage: commitMessage(),
          onCommitMessageChange: commitMessage.set,
          generatedHighlights: [],
          onInsertHighlights: noop,
          onGenerateMessage: noop,
          isGeneratingMessage: false,
          onCommit: commit,
          onCommitAndPush: noop,
          commitAction: committing() ? "commit" : null,
          hasPendingIndexMutation: indexBusy(),
          gitmojiEnabled: false,
          onOpenGitmojiPicker: noop,
          collapsible: true,
        },
        onOpenStashes: noop,
      },
    };
  });

  return (
    <View class="flex-1 bg-background" testID="testbuild-git-panel">
      {notice() ? (
        <View class="border-b border-border px-4 py-2" testID="testbuild-git-notice">
          <Text class="text-[12px] leading-[17px] text-destructive">{notice() ?? ""}</Text>
        </View>
      ) : null}
      {loaded().kind === "not-repository" && props.directory() ? (
        <View class="flex-1 items-center justify-center px-4">
          <Text class="text-[13.5px] leading-[20px] text-muted-foreground">{`${props.directory()} is not a Git repository.`}</Text>
        </View>
      ) : (
        <View class="flex-1">
          <GitView isActive view={view()} />
        </View>
      )}
    </View>
  );
}
