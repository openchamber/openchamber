import { host, View } from "nsh";

import { MachineProviderLabels } from "../../src/ui/machine-provider-labels";
import { machineProviderLabelsStates } from "../../src/ui/machine-provider-labels.states";
import { probe } from "../probe";

export function MachineProviderLabelsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {machineProviderLabelsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <MachineProviderLabels
            testID={state.id}
            directory="/work/openchamber"
            providerId={state.providerId}
            onSaved={probe(state.id === "machine-provider-labels" ? "saved" : `${state.id}:saved`)}
            onCancel={probe(state.id === "machine-provider-labels" ? "cancel" : `${state.id}:cancel`)}
            runtimeFetch={async (path, init) => {
              if (init.method === "POST") {
                probe(`post:${path}:${init.body ?? ""}`)();
                return new Response("{}", { status: 200 });
              }
              if (!state.response) return new Response("{}", { status: 500 });
              const metadata = host.params.abilities ? Object.fromEntries(state.response.models.map(({ id }) => [id, {}])) : undefined;
              return new Response(JSON.stringify({ ...state.response, metadata }), { status: 200, headers: { "Content-Type": "application/json" } });
            }}
          />
        </View>
      ))}
    </View>
  );
}
