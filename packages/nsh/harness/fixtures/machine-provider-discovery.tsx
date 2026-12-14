import { host, platform, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MachineProviderDiscovery } from "../../src/ui/machine-provider-discovery";
import type { MachineDiscoveryRequest } from "../../src/ui/machine-provider-discovery";
import {
  discoveryDirectory, discoveryFixtureOutcome, discoveryLocale, discoveryURL, machineProviderDiscoveryRows,
} from "../../src/ui/machine-provider-discovery.states";
import { probe } from "../probe";

async function discoverModels(request: MachineDiscoveryRequest) {
  const { directory, providerID, baseURL, apiKey, enrich, signal } = request;
  probe(`discover:${providerID}`)();
  if (directory === discoveryDirectory && enrich === false && !signal.aborted) {
    probe(`scoped:${providerID}`)();
  }
  if (baseURL === discoveryURL && apiKey === "fixture-key") probe(`trimmed:${providerID}`)();

  const result = discoveryFixtureOutcome(providerID, baseURL, apiKey.length > 0);
  switch (result.status) {
    case "loading":
      return new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    case "error":
      throw new Error(result.error);
    case "success":
      return result.models;
  }
}

export function MachineProviderDiscoveryFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(discoveryLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {machineProviderDiscoveryRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, baseURL, discovery }) => (
            <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }}>
              <MachineProviderDiscovery
                testID={id}
                providerId={id}
                directory={discoveryDirectory}
                initialBaseURL={baseURL}
                initialDiscovery={discovery}
                discoverModels={discoverModels}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
