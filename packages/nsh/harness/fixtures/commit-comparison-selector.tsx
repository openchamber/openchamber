import { host, platform, signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { CommitComparisonSelector } from "../../src/ui/commit-comparison-selector";
import { commitComparisonSelectorStates, comparisonCaptures, comparisonOverview } from "../../src/ui/commit-comparison-selector.states";
import type { ComparisonCapture } from "../../src/ui/commit-comparison-selector.states";
import { probe } from "../probe";

const prefix = "commit-comparison-selector";

function Fixture({ capture }: { capture?: ComparisonCapture }) {
  const interactive = host.params.interactive === "true";
  const hash = signal<string | null>(null);
  const ready = signal(capture !== "rtl");
  if (capture === "rtl") void showLocale("ar").then((loaded) => ready.set(loaded));
  useUIStore.setState({ timeFormatPreference: "24h" });
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const frames = !capture ? comparisonOverview
    : interactive && (capture === "tablet" || capture === "phone")
      ? [
          commitComparisonSelectorStates[capture],
          { ...commitComparisonSelectorStates[capture], id: `${prefix}-second` },
        ]
      : [commitComparisonSelectorStates[capture]];

  return (
    <View testID="fixture" class={`self-start items-start gap-3 bg-background p-4 text-foreground antialiased ${capture === "phone" ? "h-full w-full" : ""}`}>
      {ready() ? frames.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
          <CommitComparisonSelector
            testID={id}
            {...props}
            selectedHash={interactive ? hash() : props.selectedHash}
            defaultOpen={!interactive && "defaultOpen" in props && props.defaultOpen}
            onSelect={(commit) => {
              probe(`${id}:onSelect`)();
              probe(`${id}:selected:${commit.hash}`)();
              hash.set(commit.hash);
            }}
            onRefresh={probe(`${id}:onRefresh`)}
          />
        </View>
      )) : null}
    </View>
  );
}

export function CommitComparisonSelectorFixture() {
  return <Fixture />;
}

export const commitComparisonSelectorFixtures = comparisonCaptures.map((capture) => [
  `${prefix}-${capture}`, () => <Fixture capture={capture} />,
] as const);
