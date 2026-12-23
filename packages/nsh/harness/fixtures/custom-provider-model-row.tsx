import { host, platform, signal, View } from "nsh";

import { CustomProviderModelRow } from "../../src/ui/custom-provider-model-row";
import { customProviderModelRowStates } from "../../src/ui/custom-provider-model-row.states";
import type { CustomProviderModelRowState } from "../../src/ui/custom-provider-model-row.states";
import { probe } from "../probe";

function Row(props: { state: CustomProviderModelRowState }) {
  const { id } = props.state;
  const model = signal(props.state.model);
  const expanded = signal(props.state.expanded);
  return (
    <CustomProviderModelRow
      testID={id}
      model={model()}
      errors={props.state.errors}
      expanded={expanded()}
      onToggle={() => {
        probe(`${id}:toggle`)();
        expanded.set(!expanded());
      }}
      onChange={(key, value) => {
        probe(`${id}:change:${key}`)();
        model.set({ ...model(), [key]: value });
      }}
      onToggleCapability={(target, capability) => {
        probe(`${id}:capability:${target}:${capability}`)();
        const list = model()[target];
        model.set({ ...model(), [target]: list.includes(capability) ? list.filter((entry) => entry !== capability) : [...list, capability] });
      }}
      onToolsChange={(tools) => {
        probe(`${id}:tools:${tools}`)();
        model.set({ ...model(), tools });
      }}
      onImageGenerationChange={(image) => {
        probe(`${id}:image:${image}`)();
        model.set({ ...model(), type: image ? "image" : undefined });
      }}
      onRemove={props.state.removable ? probe(`${id}:remove`) : undefined}
    />
  );
}

export function CustomProviderModelRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {customProviderModelRowStates.map((state) => (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width, direction: state.direction }}>
          <Row state={state} />
        </View>
      ))}
    </View>
  );
}
