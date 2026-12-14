import type { GitActionRecovery } from "@/components/views/git/useGitOperationRecovery";
import type { GitNetworkOperation } from "@/lib/api/types";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { entry: GitActionRecovery | undefined; className?: string };
};

const runtimeIdentity = { id: "server-a", platform: "web" } as const;
const system = { mode: "system", verification: { status: "unverified", reason: "system-credentials" } } as const;
const main = "refs/heads/main";
const endpoint = { displayUrl: "https://example.com/repo.git", fingerprint: "parent" };
const remote = { name: "origin", endpoint, sourceRef: main, destinationRef: main };
const original = {
  operationId: "git_original",
  runtimeIdentity,
  transport: { fetch: system, push: system },
  target: {
    operation: "sync",
    repositoryId: "repo-a",
    bindingRevision: 1,
    configRevision: "config-a",
    fetch: { ...remote, destinationRef: "refs/remotes/origin/main" },
    pull: { destinationRef: main },
    push: remote,
  },
  completedSteps: [],
  state: "running",
} satisfies GitNetworkOperation;

const pending = (operationId: string): NonNullable<GitActionRecovery["pending"]>[number] => ({
  operationId,
  runtimeIdentity,
  runtimeKey: "a".repeat(64),
  repositoryId: "repo-a",
  operation: "sync",
  targetDigest: "b".repeat(64),
});

const read = (operation: GitNetworkOperation, availability: GitActionRecovery["reads"][number]["availability"] = "available") => ({
  runtimeKey: "runtime-a",
  operation,
  availability,
});

const available = read(original);
const unavailable = read(original, "unavailable");
const idle: GitActionRecovery = { reads: [], executing: false, checking: false };
const blocked = { ...idle, reads: [unavailable] };

const authorization = { code: "AUTHENTICATION_REQUIRED", message: "Grant required" } as const;
const submodule = { path: "vendor/module", status: "authorization-required", endpoint: { displayUrl: "https://modules.example/module.git", fingerprint: "module" } } as const;
const hydration: GitNetworkOperation = {
  operationId: "git_hydration",
  runtimeIdentity,
  transport: { mode: "anonymous", verification: { status: "anonymous" } },
  target: {
    operation: "checkout-hydration", repositoryId: "repo-a", bindingRevision: 1, configRevision: "config-a",
    remote: { name: remote.name, endpoint },
    requirements: [{ kind: "submodule", path: submodule.path, endpoint: submodule.endpoint }, { kind: "lfs", path: "assets/logo.psd", endpoint }],
  },
  state: "failed",
  completedSteps: ["validated"],
  error: authorization,
  hydration: {
    status: "authorization-required",
    submodules: [{ ...submodule, error: authorization }, { path: "vendor/ready", status: "succeeded" }],
    lfs: [{ path: "assets/logo.psd", status: "client-missing" }, { path: "assets/local.psd", status: "not-needed" }],
  },
};

function state(name: string, entry: GitActionRecovery | undefined, width = 350, direction: State["direction"] = "ltr"): State {
  return { id: `git-operation-status-${name}`, width, direction, props: { entry } };
}

export const gitOperationStatusColumns: readonly (readonly State[])[] = [
  [
    state("base", blocked),
    state("checking", { ...blocked, checking: true }),
    state("restored", { ...idle, checking: true, problem: "reconciling", pending: [pending("git_saved"), pending("git_saved_second")] }),
    state("missing", undefined),
    state("empty", idle),
    state("reconciling-empty", { ...idle, checking: true, pending: [], problem: "reconciling" }),
  ],
  [
    state("running", {
      ...idle,
      reads: [available, read({ ...original, operationId: "git_second" })],
      pending: [pending(original.operationId)],
    }),
    state("partial", { ...idle, reads: [read({
      ...original,
      state: "partial",
      error: { code: "TRANSPORT_FAILED", message: "Push rejected" },
      completedSteps: ["transferred", "updated-local-repository"],
      stepResults: [{ step: "fetch", status: "succeeded" }, { step: "pull", status: "succeeded" }, { step: "push", status: "failed" }],
    })] }),
    state("hydration", { ...idle, reads: [read(hydration)] }),
    state("storage", { ...idle, problem: "storage" }),
    state("capacity", { ...idle, problem: "capacity" }),
    state("executing", { ...idle, executing: true, reads: [available, read({ ...original, state: "planned" })] }),
    state("succeeded", { ...idle, reads: [read({ ...original, state: "succeeded" })] }),
  ],
  [
    state("rtl", { ...blocked, reads: [read({ ...original, state: "planned" }, "unavailable")] }, 350, "rtl"),
    state("unknown", { ...idle, reads: [unavailable, read({
      ...original,
      operationId: "git_unknown",
      state: "outcome-unknown",
      error: { code: "OUTCOME_UNKNOWN", message: "The connection closed." },
    })] }),
    state("repository", { ...idle, problem: "repository" }),
    state("settled", { ...idle, reads: [
      read({ ...original, state: "cancelled", error: { code: "CANCELLED", message: "Transfer cancelled." } }),
      read({ ...original, operationId: "git_conflict", state: "conflicted", error: { code: "CONFLICT", message: "Local changes overlap." } }),
    ] }),
  ],
  [
    state("narrow", {
      ...blocked,
      problem: "capacity",
      pending: [pending("git_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")],
      reads: [read({
        ...original,
        operationId: "git_expired",
        state: "failed",
        error: {
          code: "TRANSPORT_FAILED",
          message: "Die Übertragung wurde unterbrochen. Der Server hat die Verbindung geschlossen, bevor die Änderungen vollständig übertragen waren.",
        },
      }), unavailable],
    }, 152),
  ],
];

export const gitOperationStatusStates = gitOperationStatusColumns.flat();
