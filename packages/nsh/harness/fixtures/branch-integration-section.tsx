import { View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BranchIntegrationSection } from "../../src/ui/branch-integration-section";
import {
  branchIntegrationSectionColumns,
  branchIntegrationSectionOverlays,
} from "../../src/ui/branch-integration-section.states";
import { probe } from "../probe";

type State = (typeof branchIntegrationSectionOverlays)[number];

function Frame({ state }: { state: State }) {
  const { id, width, direction, props } = state;
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View testID={id}>
        <BranchIntegrationSection
          {...props}
          testID={id}
          onMerge={(target) => {
            probe(`${id}:merge`)();
            probe(`${id}:target:${JSON.stringify(target)}`)();
          }}
          onRebase={(target) => {
            probe(`${id}:rebase`)();
            probe(`${id}:target:${JSON.stringify(target)}`)();
          }}
          onOperationComplete={probe(`${id}:complete`)}
        />
      </View>
    </View>
  );
}

export function BranchIntegrationSectionFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {branchIntegrationSectionColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <Frame state={state} />)}
        </View>
      ))}
    </View>
  );
}

export const branchIntegrationSectionOverlayFixtures = branchIntegrationSectionOverlays.map((state) => [
  state.id,
  function BranchIntegrationOverlayFixture() {
    if (state.locale) void showLocale(state.locale);
    return (
      <View testID="fixture" class="self-start items-start bg-background p-4 pt-12 text-foreground antialiased">
        <Frame state={state} />
      </View>
    );
  },
] as const);
