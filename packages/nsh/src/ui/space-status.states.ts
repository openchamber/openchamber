import type { providerGrantOf } from "@/lib/spaces/spaces-api";
import type { SpaceAction, SpaceActionState } from "@/lib/spaces/spaces-store";
import type { ProviderWithModelList } from "@/stores/config/types";

import type { SpaceStatusLinesProps } from "./space-status";

type Entry = NonNullable<SpaceStatusLinesProps["entry"]>;
type Condition = NonNullable<SpaceStatusLinesProps["spaceCondition"]>;
type ProviderGrant = NonNullable<ReturnType<typeof providerGrantOf>>;
type MarkState = NonNullable<SpaceStatusLinesProps["mark"]>["state"];
type ExpectedAction = `run:${SpaceAction}` | "delete" | "settings" | "output" | `access:${string}`;
type MarkKind = "busy" | "note" | "warning" | "error" | "stopped";

type Scenario = {
  name: string;
  width?: number;
  direction?: "rtl";
  className?: string;
  hideStopped?: boolean;
  entry?: Partial<Omit<Entry, "id">>;
  mark?: MarkState;
  action?: SpaceActionState;
  condition?: Condition;
  notice?: SpaceStatusLinesProps["spaceAccessNotice"];
  providerGrants?: SpaceStatusLinesProps["providerGrants"];
  expected: { mark?: MarkKind; rows: readonly (ExpectedAction | null)[] };
};

const login = { kind: "login", id: "chat-login", provider: "openai", method: "oauth", url: "" } satisfies ProviderGrant;
const model = { kind: "custom", id: "model-key", provider: "fixture-model", url: "" } satisfies ProviderGrant;
const available = { grants: [model], access: "granted" } satisfies Partial<Entry>;
const actions = ["start", "stop", "restart_opencode", "restart", "setup", "remove"] as const satisfies readonly SpaceAction[];
const steps = ["checking_place", "creating", "downloading_image", "preparing_tools", "setting_network", "bringing_code", "giving_access"] as const;
const unknownFailure = { code: "fixture_failure", message: "Permission denied" };
const busyFailure = { code: "space_busy", message: "" };
const stoppedEntry = { state: "exited" } satisfies Partial<Entry>;
const setupFailure = { state: "failed", command: "pnpm install", index: 0, total: 1, exitCode: 1, timedOut: false, startedAt: null, finishedAt: null } satisfies Entry["setup"];
const empty = { rows: [] };
const noAction = { rows: [null] };
const spinning = { ...noAction, mark: "busy" } as const;

export const spaceStatusCatalog: ProviderWithModelList[] = [
  { id: model.provider, name: "Fixture Models", models: [], activation: "enabled", package: "fixture-models" },
  { id: login.provider, name: "OpenAI", models: [], activation: "enabled", package: "openai" },
];

const columns: readonly (readonly Scenario[])[] = [
  [
    { name: "stopped", entry: stoppedEntry, condition: { kind: "stopped" }, expected: { mark: "stopped", rows: ["run:start"] } },
    { name: "stopped-hidden", entry: stoppedEntry, hideStopped: true, condition: { kind: "stopped" }, expected: { mark: "stopped", rows: [] } },
    { name: "stopped-idle", entry: { ...stoppedEntry, stoppedIdle: true }, condition: { kind: "stopped_idle" }, expected: { mark: "stopped", rows: ["run:start"] } },
    { name: "empty", expected: empty },
    { name: "healthy", entry: available, mark: "complete", expected: empty },
    { name: "preparing-no-step", entry: { state: "preparing" }, expected: empty },
    { name: "preparing-ready", entry: { state: "preparing", step: "ready" }, expected: empty },
    { name: "preparing-failed-step", entry: { state: "preparing", step: "failed" }, expected: empty },
    ...steps.map((step): Scenario => ({
      name: `step-${step}`,
      entry: { state: "preparing", step },
      action: step === "checking_place" ? { kind: "running", action: "setup" } : undefined,
      condition: step === "checking_place" ? { kind: "busy", action: "setup" } : undefined,
      expected: spinning,
    })),
    ...actions.map((action): Scenario => ({
      name: `busy-${action}`,
      entry: action === "remove" ? { state: "failed", failure: unknownFailure } : available,
      action: { kind: "running", action },
      condition: { kind: "busy", action },
      expected: spinning,
    })),
  ],
  [
    { name: "container-gone", entry: { state: "missing" }, condition: { kind: "container_gone" }, expected: { mark: "warning", rows: ["delete"] } },
    { name: "gatekeeper-gone", entry: { damage: "gatekeeper_gone" }, condition: { kind: "gatekeeper_gone" }, expected: { mark: "error", rows: ["delete"] } },
    { name: "damaged", entry: { damage: "repairable" }, condition: { kind: "damaged" }, expected: { mark: "warning", rows: ["run:restart"] } },
    { name: "not-answering", entry: available, mark: "stale", condition: { kind: "not_answering" }, expected: { mark: "warning", rows: ["run:restart"] } },
    { name: "docker-off", entry: { state: "unreachable" }, condition: { kind: "unreachable", machine: null, gone: false }, expected: { mark: "warning", rows: ["settings"] } },
    { name: "machine-off", entry: { state: "unreachable", machine: "Studio" }, condition: { kind: "unreachable", machine: "Studio", gone: false }, expected: { ...noAction, mark: "warning" } },
    { name: "machine-removed", entry: { state: "unreachable", failure: { code: "place_not_found", message: "" } }, condition: { kind: "unreachable", machine: null, gone: true }, expected: { mark: "warning", rows: ["delete"] } },
    { name: "create-failed", entry: { state: "failed", failure: unknownFailure }, expected: { mark: "error", rows: ["run:remove"] } },
    { name: "create-failed-no-reason", entry: { state: "failed" }, expected: { mark: "error", rows: ["run:remove"] } },
    { name: "create-failed-delete-failed", entry: { state: "failed", failure: unknownFailure }, action: { kind: "failed", action: "remove", failure: busyFailure }, expected: { mark: "error", rows: [null, "run:remove"] } },
  ],
  [
    ...actions.map((action): Scenario => ({
      name: `failed-${action}`,
      entry: action === "start" ? stoppedEntry : available,
      action: { kind: "failed", action, failure: busyFailure },
      condition: { kind: "action_failed", action, failure: busyFailure },
      expected: { mark: "error", rows: [action === "remove" ? "delete" : `run:${action}`] },
    })),
    ...(["space_setup_no_commands", "space_setup_shared_skipped"] as const).map((code): Scenario => {
      const action = { kind: "failed", action: "setup", failure: { code, message: "" } } as const;
      return {
        name: code,
        entry: available,
        action,
        condition: { ...action, kind: "action_failed" },
        expected: { ...noAction, mark: "note" },
      };
    }),
    { name: "setup-interrupted", entry: { ...available, setup: { state: "interrupted", total: 1 } }, expected: { mark: "warning", rows: ["run:setup"] } },
    { name: "setup-failed", entry: { ...available, setup: setupFailure }, expected: { mark: "warning", rows: ["output"] } },
    { name: "setup-timeout", entry: { ...available, setup: { ...setupFailure, timedOut: true } }, expected: { mark: "warning", rows: ["output"] } },
    { name: "setup-queued", entry: { ...available, setup: { state: "queued", total: 1 } }, expected: empty },
    { name: "setup-done", entry: { ...available, setup: { state: "done", total: 1 } }, expected: empty },
  ],
  [
    { name: "no-model", entry: {}, notice: { kind: "no_model" }, expected: { mark: "warning", rows: ["access:null"] } },
    { name: "access-unknown", entry: { access: "unknown" }, notice: { kind: "unknown" }, expected: { ...noAction, mark: "note" } },
    { name: "access-failures", entry: { access: "unknown", accessFailures: [
      { provider: login.provider, code: "login_expired", message: "" },
      { provider: "some-provider", code: "fixture_failure", message: "" },
    ] }, notice: { kind: "unknown" }, expected: { mark: "warning", rows: ["access:openai", "access:some-provider"] } },
    { name: "access-needs-again", entry: { grants: [login, model], needsAccess: [login.id, model.id] },
      notice: { kind: "needs_again", providers: [login.provider, model.provider] },
      providerGrants: new Map<string, ProviderGrant>([[login.provider, login], [model.provider, model]]),
      expected: { mark: "warning", rows: ["access:openai", "access:fixture-model"] } },
    { name: "partial", entry: available, mark: "partial", expected: { ...noAction, mark: "warning" } },
    { name: "setup-running", entry: { ...available, setup: { state: "running", index: 1, total: 3, command: "  pnpm install\npnpm build" } }, expected: spinning },
    { name: "mixed-tones", entry: { setup: { state: "running", index: 0, total: 1, command: "pnpm build" } },
      mark: "partial", notice: { kind: "no_model" }, expected: { mark: "warning", rows: [null, "access:null", null] } },
    { name: "narrow", width: 206, className: "pt-1", entry: { ...available, setup: { ...setupFailure, command: `pnpm ${"very-long-target-".repeat(6)}` } },
      expected: { mark: "warning", rows: ["output"] } },
    { name: "rtl", width: 276, direction: "rtl", entry: { state: "unreachable", machine: "مختبر التطوير" },
      condition: { kind: "unreachable", machine: "مختبر التطوير", gone: false }, expected: { ...noAction, mark: "warning" } },
    { name: "rtl-action", width: 276, direction: "rtl", entry: stoppedEntry, condition: { kind: "stopped" }, expected: { mark: "stopped", rows: ["run:start"] } },
  ],
];

export const spaceStatusColumns = columns.map((column) => column.map((scenario) => {
  const id = `space-status-${scenario.name}`;
  const spaceId = id;
  const entry: Entry | undefined = scenario.entry && {
    id: spaceId, name: "Fixture space", placeId: "local", machine: null, projectDirectory: null, directory: null,
    projectFolder: { path: null, found: null }, state: "running", stoppedIdle: false, step: null, failure: null,
    network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
    ...scenario.entry,
  };
  const props = {
    spaceId,
    className: scenario.className,
    hideStopped: scenario.hideStopped,
    entry,
    mark: scenario.mark && { id: spaceId, name: "Fixture space", state: scenario.mark, projectDirectory: null, directory: null },
    action: scenario.action,
    spaceCondition: scenario.condition,
    spaceAccessNotice: scenario.notice,
    providerGrants: scenario.providerGrants,
  } satisfies SpaceStatusLinesProps;
  return { id, width: scenario.width ?? 298, direction: scenario.direction ?? "ltr", props, expected: scenario.expected } as const;
}));

export const spaceStatusStates = spaceStatusColumns.flat();
