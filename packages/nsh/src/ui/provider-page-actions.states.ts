import type { ProviderSources } from "@/components/sections/providers/providerSource";

export type ProviderPageActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  edit: boolean;
  disable: boolean;
  locked?: boolean;
  result?: "pending" | "missing" | "failure" | "cleanup-failure";
  props: {
    providerId: string;
    providerName: string;
    directory: string | null;
    removableFrom: ProviderSources | null;
  };
};

export const providerPaths = {
  custom: "/home/example/.config/openchamber/custom-providers.json",
  project: "/work/opencode.json",
  user: "/home/example/.config/opencode/opencode.json",
};

const sources: ProviderSources = {
  custom: { exists: true, path: providerPaths.custom },
  project: { exists: true, path: providerPaths.project },
  user: { exists: true, path: providerPaths.user },
};

export const providerMachine = "123456789abc";
const machine = `/nodes/${providerMachine}`;

function state(
  name: string,
  edit: boolean,
  disable: boolean,
  removableFrom: ProviderSources | null,
  options: {
    width?: number;
    direction?: "ltr" | "rtl";
    locked?: boolean;
    directory?: string | null;
    providerName?: string;
    result?: ProviderPageActionsState["result"];
  } = {},
): ProviderPageActionsState {
  const id = `provider-page-actions-${name}`;
  return {
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    edit,
    disable,
    locked: options.locked,
    result: options.result,
    props: {
      providerId: id,
      providerName: options.providerName ?? "Example Provider",
      directory: options.directory === undefined ? `${machine}/work` : options.directory,
      removableFrom,
    },
  };
}

export const providerPageActionsStates = [
  state("base", true, true, sources),
  state("edit-only", true, false, null),
  state("disable-only", false, true, null),
  state("remove-only", false, false, sources, { directory: null }),
  state("edit-disable", true, true, null),
  state("edit-remove", true, false, sources, { directory: `${machine}@settings`, result: "cleanup-failure" }),
  state("disable-remove", false, true, sources, { result: "missing" }),
  state("empty", false, false, null),
  state("locked", true, true, sources, { locked: true }),
  state("narrow", true, true, {
    project: { exists: true, path: sources.project.path },
    user: { exists: false, path: sources.user.path },
    custom: { exists: true, path: null },
  }, {
    width: 132,
    directory: `${machine}@settings`,
    providerName: "Example Provider for the Northern and Southern Research and Development Teams",
  }),
  state("rtl", true, true, sources, { direction: "rtl" }),
  state("busy", false, false, sources, { result: "pending" }),
  state("failure", false, false, sources, { result: "failure" }),
];
