import { host, signal, View } from "nsh";
import type { Point, ViewRef } from "nsh";
import { findLatestContextFill } from "@/stores/utils/tokenUtils";
import type { UsageWindow } from "@/types";

import { showLocale } from "../../src/lib/i18n";
import { MobileSessionMetadataButton } from "../../src/ui/mobile-session-metadata";
import { fixtureMessages, mobileSessionMetadataStates, quotaGroups, type MetadataState } from "../../src/ui/mobile-session-metadata.states";
import { probe } from "../probe";

function Frame({ state }: { state: MetadataState }) {
  const open = signal(state.open);
  const origin = signal<Point>({ x: 0, y: 0 });
  const fill = findLatestContextFill(fixtureMessages(state));
  let frame: ViewRef | undefined;
  return (
    <View
      testID={state.id}
      class="relative items-start"
      ref={(ref) => { frame = ref; }}
      onLayout={() => void frame?.measure().then((value) => {
        if (value) origin.set(value.pagePosition);
      })}
      style={{ width: state.width, height: 160, direction: state.direction }}
    >
      <MobileSessionMetadataButton
        open={open()}
        onOpenChange={(change) => {
          const next = change instanceof Function ? change(open()) : change;
          if (next === true || next === false) {
            probe(`${state.id}:open:${next}`)();
            open.set(next);
          }
        }}
        currentSessionId={state.id}
        effectiveDirectory={state.directory}
        isNewSessionDraftOpen={state.draft === true}
        contextLimit={state.limit}
        contextFill={fill}
        usageGroups={quotaGroups(state)}
        usageDisplayMode={host.params.usageMode === "remaining" ? "remaining" : "usage"}
        isUsageLoading={state.quota === "loading" || state.quota === "stale"}
        isUsageStale={state.quota === "stale"}
        formatQuotaWindowValueLabel={(_window: UsageWindow, percent: number | null) => percent === null ? "" : `${percent}%`}
        viewport={{ origin: origin(), size: { width: state.width, height: 230 } }}
        testID={state.id}
      />
    </View>
  );
}

export function MobileSessionMetadataButtonFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const selected = () => host.params.state;
  return (
    <View testID="fixture" class="w-[1180px] flex-row flex-wrap gap-3 bg-background p-4 text-foreground">
      {ready() ? mobileSessionMetadataStates.filter((state) => !selected() || state.id === selected()).map((state) => <Frame state={state} />) : null}
    </View>
  );
}
