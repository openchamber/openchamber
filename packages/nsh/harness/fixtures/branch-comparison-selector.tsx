import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BranchComparisonSelector } from "../../src/ui/branch-comparison-selector";
import {
  branchComparisonBehavior,
  branchComparisonOrdering,
  branchComparisonSelectorStates,
} from "../../src/ui/branch-comparison-selector.states";
import { probe } from "../probe";

const triggerID = "branch-comparison-selector-interactive";

function InteractiveSelector(props: { scenario: string }) {
  const ordering = props.scenario === "ordering";
  const automatic = props.scenario === "automatic";
  const initial = ordering ? branchComparisonOrdering : branchComparisonBehavior;
  const base = signal(initial.base);
  const primaryRemote = ["origin", "upstream"].find((remote) => remote === host.params.primaryRemote);
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground antialiased">
      <BranchComparisonSelector
        {...initial}
        testID={triggerID}
        base={base() ?? (automatic ? "origin/main" : null)}
        automatic={automatic && base() === null}
        mobile={host.params.mobile === "true"}
        tabletLayout={{ enabled: host.params.tablet === "true" }}
        currentBranch={props.scenario === "disabled" ? null : initial.currentBranch}
        primaryRemote={primaryRemote}
        onSelect={(ref) => {
          probe("onSelect")();
          probe(`onSelect:${ref}`)();
          base.set(ref);
        }}
        onSelectAutomatic={automatic ? () => {
          probe("onSelectAutomatic")();
          base.set(null);
        } : undefined}
      />
    </View>
  );
}

export function BranchComparisonSelectorFixture() {
  const scenario = ["ordering", "automatic", "selection", "disabled"].find((name) => name === host.params.scenario);
  if (scenario) return <InteractiveSelector scenario={scenario} />;
  void showLocale("ar");
  return (
    <View testID="fixture" class="h-[800px] w-[1280px] self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {branchComparisonSelectorStates.map((row) => (
        <View class="flex-row items-start gap-3" style={{ minHeight: row.length === 3 ? 226 : undefined }}>
          {row.map(({ id, width, direction, props, offerAutomatic }) => (
            <View testID={`${id}-frame`} class="items-start" style={{ width, direction: direction ?? "ltr" }}>
              <BranchComparisonSelector
                {...props}
                testID={id}
                onSelect={(ref) => probe(`${id}:onSelect:${ref}`)()}
                onSelectAutomatic={offerAutomatic ? probe(`${id}:onSelectAutomatic`) : undefined}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
