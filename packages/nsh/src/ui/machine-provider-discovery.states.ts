import type { MachineDiscoveryState } from "./machine-provider-discovery";

type Frame = {
  id: string;
  width: number;
  direction?: "rtl";
  baseURL?: string;
  discovery?: MachineDiscoveryState;
};

export const discoveryURL = "https://gateway.example/v1";
export const pendingDiscoveryURL = "https://gateway.example/pending";
export const discoveryDirectory = "/workspace/models";
export const discoveryLocale = "fr";
export const discoveryModels = [{ id: "local/atlas-instruct" }, { id: "local/cedar-embedding" }];
export const discoveryError = "The provider rejected the credentials for this endpoint. Enter the provider’s API key and try again.";
export const discoveryRetryError = "The selected machine could not reach the provider.";

export const machineProviderDiscoveryRows: readonly (readonly Frame[])[] = [
  [
    { id: "machine-provider-discovery-base", width: 360 },
    { id: "machine-provider-discovery-ready", width: 360, baseURL: discoveryURL },
    { id: "machine-provider-discovery-invalid", width: 360, baseURL: "gateway.example" },
  ],
  [
    { id: "machine-provider-discovery-loading", width: 360, baseURL: discoveryURL, discovery: { status: "loading" } },
    { id: "machine-provider-discovery-empty", width: 360, baseURL: discoveryURL, discovery: { status: "success", models: [] } },
    { id: "machine-provider-discovery-results", width: 360, baseURL: discoveryURL, discovery: { status: "success", models: discoveryModels } },
  ],
  [
    { id: "machine-provider-discovery-narrow-error", width: 218, baseURL: discoveryURL, discovery: { status: "error", error: discoveryError } },
    { id: "machine-provider-discovery-rtl", width: 360, direction: "rtl", baseURL: discoveryURL },
  ],
];

export const machineProviderDiscoveryStates = machineProviderDiscoveryRows.flat();

export function discoveryFixtureOutcome(providerId: string, baseURL: string, hasKey: boolean): MachineDiscoveryState {
  if (baseURL === pendingDiscoveryURL) return { status: "loading" };
  const frame = machineProviderDiscoveryStates.find(({ id }) => id === providerId);
  const initial = frame?.baseURL === baseURL ? frame?.discovery : undefined;
  if (initial?.status === "error" && hasKey) return { status: "error", error: discoveryRetryError };
  return initial ?? { status: "success", models: discoveryModels };
}
