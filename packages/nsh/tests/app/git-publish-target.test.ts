import { describe, expect, test } from "nsh/test";

import { obviousPublishTargets } from "@/components/views/git/useGitPublishChooser";
import type { GitStatus } from "@/lib/api/types";
import type { GitPublishContext } from "@/lib/boundGitNetworkOperation";

const endpoint = (url: string) => ({ displayUrl: url, fingerprint: url });
const remote = (name: string) => ({ name, fetch: endpoint(`https://example.test/${name}`), push: endpoint(`https://example.test/${name}`) });

const status = (tracking: string | null): GitStatus => ({
  current: "main", tracking, ahead: 1, behind: 0, files: [], isClean: true,
});

const context = (action: "push" | "sync", tracking: string | null, remotes: string[]): GitPublishContext => ({
  action,
  directory: "/repo",
  runtime: "local",
  bindingRead: {
    status: "missing",
    binding: null,
    revision: 1,
    repository: { repositoryId: "repo", configRevision: "c1", bare: false, remotes: remotes.map(remote) },
  },
  status: status(tracking),
  branches: { all: ["main"], current: "main", branches: {} },
});

// The Git panel's Publish and Sync call this through the ported useGitPublishChooser before asking the user.
describe("the publish and sync target the Git panel picks without asking", () => {
  test("Sync on a branch tracking origin/main fetches from and pushes to origin main", () => {
    expect(obviousPublishTargets(context("sync", "origin/main", ["origin"]))).toEqual({
      push: { remoteName: "origin", ref: "refs/heads/main" },
      fetch: { remoteName: "origin", ref: "refs/heads/main" },
    });
  });

  test("Publish of an untracked branch with one remote pushes the branch under its own name", () => {
    expect(obviousPublishTargets(context("push", null, ["origin"]))).toEqual({
      push: { remoteName: "origin", ref: "refs/heads/main" },
    });
  });

  test("Publish of an untracked branch with two remotes and no primary asks instead", () => {
    expect(obviousPublishTargets(context("push", null, ["origin", "upstream"]))).toBeNull();
  });
});
