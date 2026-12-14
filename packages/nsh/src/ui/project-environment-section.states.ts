import type { ProjectEnvironment } from "@/lib/environmentApi";

export type ProjectEnvironmentReply = ProjectEnvironment | "pending" | "fail";

export type ProjectEnvironmentSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  projectId: string;
  environment: ProjectEnvironmentReply;
};

const env = (patch: Partial<ProjectEnvironment>): ProjectEnvironment => ({
  names: ["DATABASE_URL", "NODE_ENV"],
  command: "direnv export json",
  secrets: [],
  agents: true,
  status: { state: "applied", count: 3 },
  ...patch,
});

const state = (key: string, environment: ProjectEnvironmentReply, width = 560, direction: "ltr" | "rtl" = "ltr"): ProjectEnvironmentSectionState => ({
  id: `project-environment-section-${key}`,
  width,
  direction,
  projectId: `project-${key}`,
  environment,
});

export const RELOADED_ENVIRONMENT: ProjectEnvironment = env({ status: { state: "applied", count: 1 } });

export const projectEnvironmentSectionStates: readonly ProjectEnvironmentSectionState[] = [
  state("loading", "pending"),
  state("failed", "fail"),
  state("empty", env({ names: [], command: null, status: null })),
  state("applied", env({})),
  state("timeout", env({ status: { state: "failed", reason: "timeout" } })),
  state("exit-code", env({ status: { state: "failed", reason: "exit", exitCode: 2 } })),
  state("stopped", env({ status: { state: "failed", reason: "exit", exitCode: null } })),
  state("secrets", env({ secrets: ["GITHUB_TOKEN", "NPM_TOKEN"], agents: false })),
  state("long", env({ command: "nix develop --command bash -c 'direnv export json' --impure --accept-flake-config", names: ["A_VERY_LONG_VARIABLE_NAME_FOR_THE_RELEASE_PIPELINE_CREDENTIALS"] })),
  state("narrow", env({}), 280),
  state("rtl", env({}), 560, "rtl"),
];
