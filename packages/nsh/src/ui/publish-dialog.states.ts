import type { GitBranch, GitStatus } from "@/lib/api/types";
import type { GitPublishContext } from "@/lib/boundGitNetworkOperation";
import type { SourceControlBindingRead, SourceControlRepositoryBinding } from "@/lib/source-control/types";

type Remote = SourceControlRepositoryBinding["remotes"][number];

export type PublishDialogFixtureState = {
  id: string;
  frame: { width: number; height: number };
  direction: "ltr" | "rtl";
  context: GitPublishContext;
};

const FRAME = { width: 720, height: 720 };

const endpoint = (url: string) => ({ displayUrl: url, fingerprint: url });

const remote = (name: string, url: string, mode: "system" | "anonymous" = "system"): Remote =>
  mode === "anonymous"
    ? { name, fetch: endpoint(url), push: endpoint(url), readiness: "ready", mode: "anonymous" }
    : { name, fetch: endpoint(url), push: endpoint(url), readiness: "ready", mode: "system" };

const bindingRead = (remotes: Remote[]): SourceControlBindingRead => ({
  status: "bound",
  revision: 1,
  repository: { repositoryId: "repo", configRevision: "1", bare: false, remotes: remotes.map(({ name, fetch, push }) => ({ name, fetch, push })) },
  binding: { repositoryId: "repo", revision: 1, providers: [], remotes, auxiliary: [], state: "bound", configRevision: "1" },
});

const status = (current: string, tracking: string | null): GitStatus => ({ current, tracking, ahead: 2, behind: 0, files: [], isClean: true });

const branches = (all: string[]): GitBranch => ({ all, current: all[0] ?? "", branches: {} });

const origin = remote("origin", "https://github.com/example/openchamber.git");
const fork = remote("fork", "git@github.com:someone/openchamber.git");
const mirror = remote("mirror", "https://mirror.example.com/openchamber.git", "anonymous");

const refs = branches(["feature/publish", "main", "remotes/origin/HEAD", "remotes/origin/main", "remotes/origin/feature/publish", "remotes/fork/main"]);

const context = (action: "push" | "sync", remotes: Remote[], current: string, tracking: string | null): GitPublishContext => ({
  action,
  directory: "/workspace/openchamber",
  runtime: "local",
  bindingRead: bindingRead(remotes),
  status: status(current, tracking),
  branches: refs,
});

export const publishDialogStates: readonly PublishDialogFixtureState[] = [
  { id: "publish-dialog", frame: FRAME, direction: "ltr", context: context("push", [origin, fork, mirror], "feature/publish", "origin/feature/publish") },
  { id: "publish-dialog-single-remote", frame: FRAME, direction: "ltr", context: context("push", [origin], "feature/publish", null) },
  { id: "publish-dialog-choose-remote", frame: FRAME, direction: "ltr", context: context("push", [origin, fork], "feature/publish", null) },
  { id: "publish-dialog-anonymous", frame: FRAME, direction: "ltr", context: context("push", [mirror, origin], "feature/publish", "mirror/feature/publish") },
  { id: "publish-dialog-no-remotes", frame: FRAME, direction: "ltr", context: context("push", [], "feature/publish", null) },
  { id: "publish-dialog-sync", frame: FRAME, direction: "ltr", context: context("sync", [origin, fork], "feature/publish", "origin/feature/publish") },
  { id: "publish-dialog-sync-untracked", frame: FRAME, direction: "ltr", context: context("sync", [origin, fork, mirror], "feature/publish", null) },
  { id: "publish-dialog-sync-fetch-first", frame: FRAME, direction: "ltr", context: context("sync", [mirror, origin], "feature/publish", "mirror/feature/publish") },
  { id: "publish-dialog-long", frame: FRAME, direction: "ltr", context: context("push", [remote("a-remote-with-a-long-name", "https://git.example.com/a/very/long/path/to/a/repository/that/keeps/going/openchamber.git")], "feature/a-branch-name-long-enough-to-wrap-the-description-line", null) },
  { id: "publish-dialog-narrow", frame: { width: 360, height: 720 }, direction: "ltr", context: context("sync", [origin, fork], "feature/publish", "origin/feature/publish") },
  { id: "publish-dialog-rtl", frame: FRAME, direction: "rtl", context: context("sync", [origin, fork], "feature/publish", "origin/feature/publish") },
];

export function publishDialogState(unit: string | undefined) {
  return publishDialogStates.find(({ id }) => id === unit) ?? publishDialogStates[0];
}
