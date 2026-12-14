import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MachineProviderEndpoint } from "../../src/ui/machine-provider-endpoint";
import type { MachineProviderEndpointRequest } from "../../src/ui/machine-provider-endpoint";
import { fixtureKey, fixtureLocale, machineProviderEndpointColumns } from "../../src/ui/machine-provider-endpoint.states";
import { probe } from "../probe";

export function MachineProviderEndpointFixture() {
  const ready = signal(false);
  void showLocale(fixtureLocale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? machineProviderEndpointColumns.map((column) => (
        <View class="items-start gap-3" style={{ width: 300 }}>
          {column.map(({ id, width, direction, props, outcome }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <MachineProviderEndpoint
                {...props}
                testID={id}
                onSaved={probe(`${id}:saved`)}
                saveEndpoint={async (request: MachineProviderEndpointRequest) => {
                  probe(`${id}:submit`)();
                  probe(`${id}:payload:${JSON.stringify({
                    providerID: request.providerID,
                    directory: request.directory,
                    version: request.version,
                    baseURL: request.baseURL,
                    copyID: request.copyID,
                    keyMatchesFixture: request.key === fixtureKey,
                  })}`)();
                  if (outcome === "saved" || (outcome === "conflict" && request.copyID)) return { ok: true };
                  return { ok: false, code: outcome };
                }}
              />
            </View>
          ))}
        </View>
      )) : null}
    </View>
  );
}
