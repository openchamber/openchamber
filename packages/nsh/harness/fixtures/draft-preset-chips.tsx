import { View } from "nsh";

import type { ResolvedStarter, UseDraftStartersResult } from "@/components/chat/useDraftStarters";
import { getBuiltInStarter } from "@/lib/draftStarters";
import { useUIStore } from "@/stores/useUIStore";

import { translate } from "../../src/lib/i18n";
import { DraftPresetChips } from "../../src/ui/draft-preset-chips";
import { DRAFT_PRESET_STARTERS, draftPresetChipsStates } from "../../src/ui/draft-preset-chips.states";
import { probe } from "../probe";

const resolved: ResolvedStarter[] = DRAFT_PRESET_STARTERS.flatMap((ref) => {
  const builtin = getBuiltInStarter(ref.name);
  return builtin ? [{
    id: `global:${ref.type}:${ref.name}`, ref, group: "global" as const, label: translate(builtin.labelKey), icon: builtin.icon, submitText: builtin.command, shared: false,
  }] : [];
});

function startersFor(id: string): UseDraftStartersResult {
  return {
    global: resolved,
    project: [],
    pinnable: [],
    hasProject: false,
    ensureLoaded: probe(`${id}-ensure-loaded`),
    addStarter: probe(`${id}-add`),
    removeStarter: probe(`${id}-remove`),
    reorder: probe(`${id}-reorder`),
    shareStarter: probe(`${id}-share`),
    unshareStarter: probe(`${id}-unshare`),
  };
}

export function DraftPresetChipsFixture() {
  useUIStore.setState({ draftStartersVisible: true, globalDraftStarters: DRAFT_PRESET_STARTERS });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {draftPresetChipsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <DraftPresetChips testID={state.id} onSubmit={probe(`${state.id}-submit`)} draftStarters={startersFor(state.id)} />
        </View>
      ))}
    </View>
  );
}
