import { cleanup, host, platform, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { label, locale, showLocale } from "../../src/lib/i18n";
import { AutoReviewStrip } from "../../src/ui/auto-review-strip";
import { autoReviewStripStates } from "../../src/ui/auto-review-strip.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

type State = (typeof autoReviewStripStates)[number];

function ReviewCase({ state }: { state: State }) {
  const { id, width, direction, run, defaultUnfolded } = state;
  const active = signal(run);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <AutoReviewStrip
        testID={id}
        run={active()}
        defaultUnfolded={defaultUnfolded}
        removeRun={async (sessionID, directory) => {
          probe(`remove:${sessionID}:${directory}`)();
          if (host.params.removeFails === "true") throw new Error("Offline");
          active.set(undefined);
        }}
      />
    </View>
  );
}

export function AutoReviewStripFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const openContextPanelTab = useUIStore.getState().openContextPanelTab;
  useUIStore.setState({
    openContextPanelTab: (directory, tab) => {
      probe(`open:${directory}:${tab.dedupeKey}:${tab.mode}:${tab.label}:${tab.sessionTitleFallback}:${tab.readOnly}`)();
    },
  });
  cleanup(() => useUIStore.setState({ openContextPanelTab }));

  const groups = host.params.case
    ? [autoReviewStripStates.filter((state) => state.id === host.params.case)]
    : [autoReviewStripStates.slice(0, 7), autoReviewStripStates.slice(7)];

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-12 text-foreground antialiased">
      <View class="flex-row items-start gap-4">
        {groups.map((group) => (
          <View class="items-start gap-3">
            {group.map((state) => <ReviewCase state={state} />)}
          </View>
        ))}
      </View>
      <View
        testID={locale() === "ar" ? "auto-review-strip-arabic-ready" : "auto-review-strip-arabic"}
        role="button"
        accessibilityLabel={label("ar")}
        onPress={() => void showLocale("ar")}
        class="h-7 w-24 items-center justify-center"
      >
        <Text class="text-[14px] leading-[20px]">{label("ar")}</Text>
      </View>
      {host.params.removeFails === "true" ? <Toaster /> : null}
    </View>
  );
}
