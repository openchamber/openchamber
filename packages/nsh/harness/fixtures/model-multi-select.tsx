import { View } from "nsh";

import { ModelMultiSelect } from "../../src/ui/model-multi-select";
import { modelMultiSelectProviders, modelMultiSelectStates } from "../../src/ui/model-multi-select.states";
import { probe } from "../probe";

export function ModelMultiSelectFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {modelMultiSelectStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ModelMultiSelect
            testID={id}
            {...props}
            providers={modelMultiSelectProviders}
            onAdd={(model) => probe(`${id}:onAdd:${model.providerID}/${model.modelID}`)()}
            onRemove={(index) => probe(`${id}:onRemove:${index}`)()}
            onUpdate={(index, model) => probe(`${id}:onUpdate:${index}:${model.modelID}:${model.variant ?? "default"}`)()}
            onToggleFavoriteModel={(providerID, modelID) => probe(`${id}:toggleFavorite:${providerID}/${modelID}`)()}
          />
        </View>
      ))}
    </View>
  );
}
