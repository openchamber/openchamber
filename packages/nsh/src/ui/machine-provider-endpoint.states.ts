import type { MachineProviderEndpointProps } from "./machine-provider-endpoint";

type Props = Pick<MachineProviderEndpointProps, "providerId" | "version" | "directory" | "defaultOpen" | "defaultDraft" | "saving">;

export type MachineProviderEndpointState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Props;
  outcome: "saved" | "conflict" | "interrupted" | "disconnected" | "forbidden" | "busy";
};

export const fixtureLocale = "de";
export const fixtureUrl = "https://provider.example/v1";
export const fixtureKey = "fixture-input";

function state(
  name: string,
  draft?: Props["defaultDraft"],
  outcome: MachineProviderEndpointState["outcome"] = "saved",
  width = 300,
  direction: MachineProviderEndpointState["direction"] = "ltr",
): MachineProviderEndpointState {
  return {
    id: `machine-provider-endpoint-${name}`,
    width,
    direction,
    props: {
      providerId: `provider-${name}`,
      version: "fixture-version",
      directory: "/workspace/provider",
      defaultOpen: draft !== undefined,
      defaultDraft: draft,
      saving: outcome === "busy",
    },
    outcome,
  };
}

const ready = { url: fixtureUrl, key: fixtureKey };
const conflict = { ...ready, result: "conflict" };

export const machineProviderEndpointColumns = [
  [
    state("closed"),
    state("ready", ready),
    state("disconnected", { ...ready, copyId: "provider-disconnected-new", result: "disconnected" }, "disconnected", 240, "rtl"),
  ],
  [
    state("empty", {}, "conflict"),
    state("invalid-url", { ...ready, url: "not-an-address" }),
    state("busy", ready, "busy"),
  ],
  [
    state("conflict", { ...conflict, copyId: "provider-conflict-new" }, "conflict"),
    state("failed", { ...ready, result: "forbidden" }, "forbidden"),
    state("interrupted", { ...ready, result: "interrupted" }, "interrupted"),
  ],
  [
    state("conflict-empty-id", conflict, "conflict"),
    state("conflict-same-id", { ...conflict, copyId: "provider-conflict-same-id" }, "conflict"),
    state("narrow", { url: `${fixtureUrl}/a/provider/with/a/long/endpoint/for/completion/requests` }, "saved", 204),
  ],
] as const;

export const machineProviderEndpointStates = machineProviderEndpointColumns.flat();
