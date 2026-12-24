import "../../src/host/install";

import { Storage, View, cleanup, host, mount } from "nsh";

import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";

import { BranchPullTab } from "../../src/app/context-panel/branch-pull-tab";
import { refreshIntegrationRegistries } from "../../src/app/settings-pages/integration-registries";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { PULL_DIRECTORY, PULL_READS } from "./branch-pull-keys";

// A stand-in server with one signed-in repository, behind the runtime API code React calls.
const HOST = { provider: "github", instance: "github.com" };
const REPO = "https://github.com/acme/app";
const REMOTE = { displayUrl: `${REPO}.git`, fingerprint: "f".repeat(64) };
const project = { ...HOST, id: "acme/app", owner: "acme", name: "app", url: REPO };
const user = { ...HOST, id: "7", username: "octo", name: "Octo" };
const account = {
  id: "cred", credentialId: "cred", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available",
  user, current: true, source: "pat", status: "valid", usable: true,
};
const repository = { supported: true, repositoryId: "repo_c", configRevision: "cfg", bare: false, remotes: [{ name: "origin", fetch: REMOTE, push: REMOTE }] };
const binding = {
  repository, revision: 1,
  binding: {
    repositoryId: "repo_c", configRevision: "cfg", revision: 1, state: "bound", auxiliary: [], remotes: [],
    providers: [{ ...HOST, accountId: "cred", primaryRemote: "origin", readiness: "ready", endpoint: REMOTE, repository: { owner: "acme", name: "app" } }],
  },
};
const capabilities = {
  identity: HOST, authentication: true, authenticationMethods: ["pat"], multipleAccounts: true, projects: true, issues: true,
  changeRequests: true, draftChangeRequests: true, draftConversion: true, mergeChangeRequests: true, mergeMethods: ["squash"], ci: true,
};
const branches = {
  all: ["main", "feature", "remotes/origin/main", "remotes/origin/feature"], current: "feature", defaultBranches: { origin: "main" },
  branches: { main: { ahead: 0, behind: 0 }, feature: { ahead: 1, behind: 0 } },
};
let title = "Align the header";
let logs = 0;
let statuses = 0;
let applied = 0;
const record = () => void Storage.setItem(PULL_READS, JSON.stringify({ logs, statuses, applied }));

const COMMENT = { author: { login: "mona" }, createdAt: "2026-12-20T09:00:00Z", canUpdate: false, canDelete: false, line: 3, review: null };
const comments = [
  { ...COMMENT, id: "1", body: "Folded remark", url: `${REPO}/pull/3#1`, path: "a.ts", thread: { id: "T1", resolved: true, canResolve: true, canReply: true, replies: [] } },
  { ...COMMENT, id: "2", body: "Open remark", url: `${REPO}/pull/3#2`, path: "a.ts", thread: { id: "T2", resolved: false, canResolve: true, canReply: true, replies: [] } },
];

const pull = () => ({
  ...HOST, id: "acme/app#3", number: 3, project, title, body: "Keeps the actions visible.", url: `${REPO}/pull/3`,
  state: "open", draft: false, base: "main", head: "feature", headSha: "b".repeat(40), author: user,
});

const answers = {
  "/api/git/projects": () => ({ projects: [{ directory: PULL_DIRECTORY, isGitRepository: true, root: PULL_DIRECTORY, worktrees: [] }] }),
  "/api/git/check": () => ({ isGitRepository: true }),
  "/api/git/status": () => ({ current: "feature", tracking: "origin/feature", ahead: 0, behind: 0, files: [], isClean: true }),
  "/api/git/branches": () => branches,
  "/api/git/remotes": () => [{ name: "origin", fetchUrl: REMOTE.displayUrl, pushUrl: REMOTE.displayUrl }],
  "/api/git/toplevel": () => ({ root: PULL_DIRECTORY, prefix: "" }),
  "/api/git/branch-base": () => ({ base: null }),
  "/api/git/log": () => { logs += 1; return { all: [], latest: null, total: 0 }; },
  "/api/source-control/binding": () => binding,
  "/api/source-control/repository-context": () => repository,
  "/api/source-control/instances": () => ({ instances: [HOST] }),
  "/api/source-control/github/auth/status": () => ({ ...HOST, status: "connected", connected: true, user, accounts: [account] }),
  "/api/source-control/github/capabilities": () => capabilities,
  "/api/source-control/github/pr/status": () => {
    statuses += 1;
    return { identity: HOST, project, branch: "feature", defaultBranch: "main", changeRequest: host.params.none ? null : pull(), canMerge: true };
  },
  "/api/source-control/github/references": () => ({ connected: true, repo: { owner: "acme", repo: "app", url: REPO }, items: [], cursor: null, hasMore: false, total: 0 }),
  "/api/source-control/github/references/detail": () => ({
    connected: true,
    detail: {
      number: 3, body: "Keeps the actions visible.", writeAccess: true, branchWriteAccess: true, comments: host.params.threads ? comments : [], commentTotal: host.params.threads ? comments.length : 0,
      pull: { reviewDecision: null, reviewers: [], additions: 2, deletions: 1, changedFiles: 1, commits: [], commitTotal: 1 },
    },
  }),
} satisfies Record<string, () => object>;

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid");
  if (!pathname.startsWith("/api/")) return nativeFetch(input, init);
  const answer = Object.entries(answers).find(([path]) => path === pathname)?.[1]();
  record();
  if (!answer) console.warn(`not in the stand: ${pathname}`);
  return new Response(JSON.stringify(answer ?? { error: "not in the stand" }), { status: answer ? 200 : 404, headers: { "content-type": "application/json" } });
};

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ directory: () => PULL_DIRECTORY, sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });
useDirectoryStore.setState({ currentDirectory: PULL_DIRECTORY });

mount(() => {
  refreshIntegrationRegistries(() => 0);
  cleanup(host.on("rename-pull", () => {
    title = "Align the header again";
    const { entries, refresh } = useGitHubPrStatusStore.getState();
    void Promise.all(Object.keys(entries).map((key) => refresh(key, { force: true, silent: true }))).then(() => {
      applied += 1;
      record();
    });
  }));
  return <View class="h-full w-full"><BranchPullTab testID="pull" directory={PULL_DIRECTORY} /></View>;
});
