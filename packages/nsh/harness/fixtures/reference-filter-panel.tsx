import { View } from "nsh";

import { ReferenceFilterPanel } from "../../src/ui/reference-filter-panel";
import type { ReferenceFilterLabelChoices, ReferenceFilterLabelSection } from "../../src/ui/reference-filter-panel";
import { referenceFilterLabelChoices, referenceFilterLabelError, referenceFilterPanelColumns } from "../../src/ui/reference-filter-panel.states";
import type { ReferenceFilterPanelState } from "../../src/ui/reference-filter-panel.states";
import { probe } from "../probe";

function labelSection(state: ReferenceFilterPanelState): ReferenceFilterLabelSection | null {
  const section = state.labelSection;
  if (!section) return null;
  const onChange = (labels: string[]) => probe(`${state.id}:labels:${labels.join(",")}`)();
  return { ...section, onChange };
}

function providerChoices(status: ReferenceFilterPanelState["provider"]): ReferenceFilterLabelChoices | undefined {
  switch (status) {
    case "ready": return { status, items: referenceFilterLabelChoices };
    case "empty": return { status: "ready", items: [] };
    case "error": return { status, message: referenceFilterLabelError };
    case "loading":
    case "unsupported": return { status };
    default: return undefined;
  }
}

export function ReferenceFilterPanelFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {referenceFilterPanelColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: state.width, direction: state.direction }}>
              <ReferenceFilterPanel
                testID={state.id}
                title={state.title}
                summary={state.summary}
                appearance={state.appearance}
                mobile={state.mobile}
                ariaLabel={state.ariaLabel}
                triggerTitle={state.triggerTitle}
                groups={state.groups.map((group, index) => ({
                  ...group,
                  onSelect: (value: string) => probe(`${state.id}:group-${index}:${value}`)(),
                }))}
                labelSection={labelSection(state)}
                providerLabelChoices={providerChoices(state.provider)}
                onClearAll={state.clearAll ? probe(`${state.id}:clear-all`) : undefined}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
