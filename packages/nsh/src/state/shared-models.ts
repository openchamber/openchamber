import { useConfigStore } from "@/stores/useConfigStore";

import { adoptSharedModels, sharedModelsBehind } from "../host/shared-models";

export function followSharedModels(): void {
  adoptSharedModels();
  useConfigStore.subscribe((state, before) => {
    if (state.modelsMetadata === before.modelsMetadata) return;
    const modelsMetadata = sharedModelsBehind(state.modelsMetadata);
    if (modelsMetadata) useConfigStore.setState({ modelsMetadata });
  });
}
