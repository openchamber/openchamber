import { describe, expect, test } from "bun:test";
import { effectiveRepositoryBinding, hasConfigChangedGrant, isKnownMergeMethod } from "@/lib/source-control/types";
const repository = {
  directory: "/repo",
  repositoryId: "repo-1",
  configRevision: "cfg-3",
  remotes: [
    { name: "origin", url: "https://example.com/o/r.git" },
    { name: "upstream", url: "git@example.com:u/r.git" }
  ]
};
const binding = {
  repositoryId: "repo-1",
  revision: 4,
  providers: [{ provider: "github", instance: "github.com", accountId: "a", primaryRemote: "origin", readiness: "ready", endpoint: null }],
  remotes: [{ name: "origin", url: "u", mode: "system", readiness: "ready" }],
  auxiliary: [],
  state: "bound",
  configRevision: "cfg-3"
};

describe("effectiveRepositoryBinding", () => {
  test("missing binding builds a system one", () => {
    expect(effectiveRepositoryBinding({ status: "missing", binding: null, repository, revision: 2 }));
  });
  test("missing binding with no remotes", () => {
    expect(effectiveRepositoryBinding({ status: "missing", binding: null, repository: { ...repository, remotes: [] }, revision: 0 }));
  });
  test("bound returns the stored binding", () => {
    const read = { status: "bound", binding, repository, revision: 4 };
    expect(effectiveRepositoryBinding(read) === read.binding);
  });
  test("needs attention returns the stored binding", () => {
    expect(effectiveRepositoryBinding({ status: "needs-attention", binding: { ...binding, state: "needs-attention" }, repository, revision: 4 }));
  });
});

describe("hasConfigChangedGrant", () => {
  test("all ready", () => {
    expect(hasConfigChangedGrant(binding));
  });
  test("empty", () => {
    expect(hasConfigChangedGrant({ ...binding, providers: [], remotes: [] }));
  });
  test("provider changed", () => {
    expect(hasConfigChangedGrant({ ...binding, providers: [{ ...binding.providers[0], readiness: "config-changed" }] }));
  });
  test("remote changed", () => {
    expect(hasConfigChangedGrant({ ...binding, remotes: [{ ...binding.remotes[0], readiness: "config-changed" }] }));
  });
  test("other readiness values", () => {
    expect(hasConfigChangedGrant({ ...binding, providers: [{ ...binding.providers[0], readiness: "account-unavailable" }], remotes: [{ ...binding.remotes[0], readiness: "confirmation-required" }] }));
  });
});

describe("isKnownMergeMethod", () => {
  test("values", () => {
    expect(["merge", "squash", "rebase", "submit", "", "Merge", "fast-forward"].map(isKnownMergeMethod));
  });
});
