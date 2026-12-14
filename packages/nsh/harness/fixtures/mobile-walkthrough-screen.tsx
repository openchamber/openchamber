import { computed, signal, Text, View } from "nsh";

import { buildWalkthroughView } from "@/lib/walkthrough/model";

import { direction, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileWalkthroughScreen } from "../../src/ui/mobile-walkthrough-screen";
import type { MobileWalkthroughScreenProps } from "../../src/ui/mobile-walkthrough-screen";
import { mobileWalkthroughEntry, mobileWalkthroughScreenStates, mobileWalkthroughSubtitle, walkthroughMobileDirectory, walkthroughMobileTarget } from "../../src/ui/mobile-walkthrough-screen.states";
import type { WalkthroughMobileState } from "../../src/ui/mobile-walkthrough-screen.states";
import { probe } from "../probe";

export function MobileWalkthroughScreenFixture() {
  const selected = signal<WalkthroughMobileState>("ready");
  const active = signal("client");
  const scroll = signal<string | null>(null);
  const visited = signal<ReadonlySet<string>>(new Set());
  const collapsed = signal<ReadonlySet<string>>(new Set());
  const reviewed = signal(new Set<string>());
  const result = signal("");
  const entry = computed(() => mobileWalkthroughEntry(selected()));
  const view = computed(() => buildWalkthroughView(entry().result));
  const chooseStop = (id: string) => {
    probe(`stop:${id}`)();
    active.set(id);
    scroll.set(id);
    visited.set(new Set([...visited(), id]));
  };
  const step = (delta: number) => {
    probe(`step:${delta}`)();
    const stops = view()?.stops ?? [];
    const index = stops.findIndex((item) => item.stop.id === active());
    const item = stops[Math.max(0, Math.min(stops.length - 1, index + delta))];
    if (item) chooseStop(item.stop.id);
  };
  const toggle = (values: ReadonlySet<string>, id: string) => {
    const next = new Set(values);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const allCollapsed = () => {
    const stops = view()?.stops ?? [];
    return stops.length > 0 && stops.every(({ stop }) => collapsed().has(stop.id));
  };
  const noAction = () => undefined;
  const blocked = computed(() => selected() === "blocked" ? {
    reason: "server-unsupported" as const,
    model: undefined,
    requiredChars: undefined,
    availableChars: undefined,
  } : undefined);
  const review = computed<NonNullable<MobileWalkthroughScreenProps["review"]>>(() => ({
    entry: entry(),
    view: view(),
    isGenerating: selected() === "stages",
    showStages: selected() === "stages",
    stageProgress: { completedCount: 0, activeIndex: selected() === "stages" ? 0 : null, holding: false },
    blocked: blocked(),
    regenerateBlocked: undefined,
    errorMessage: undefined,
    languageMissing: false,
    modelMissing: false,
    shownLocale: entry().result ? "en" : undefined,
    activeLanguage: "en",
    selectLanguage: noAction,
    activeModelId: "",
    activeProviderId: "",
    hasActiveModel: false,
    modelProviders: undefined,
    isStructuredOutputCapable: () => true,
    selectModel: noAction,
    generateDisabled: true,
    handleGenerate: noAction,
    cancel: () => selected.set("empty"),
    retry: () => {
      probe("retry")();
      result.set("Retry requested");
    },
    switchToSavedModel: noAction,
    activeStopId: active(),
    activeStopPosition: view()?.stops.find((item) => item.stop.id === active())?.position ?? 1,
    visitedStopIds: visited(),
    scrollToStopId: scroll(),
    clearScrollRequest: () => scroll.set(null),
    handleActiveStopChange: (id) => active.set(id),
    handleSelectStop: chooseStop,
    step,
  }));
  return (
    <View testID="fixture" class="w-[460px] self-start gap-2 bg-background p-3">
      <View class="flex-row flex-wrap gap-1">
        {mobileWalkthroughScreenStates.map(({ id, label }) => (
          <Button testID={`mobile-walkthrough-state-${id}`} variant="ghost" size="xs" label={label} onPress={() => {
            if (id === "stages" || id === "regenerated") {
              active.set("client");
              visited.set(new Set());
              collapsed.set(new Set());
            }
            selected.set(id);
            result.set("");
          }} />
        ))}
      </View>
      <View testID={`mobile-walkthrough-frame-${selected()}`} style={{ width: selected() === "rtl" ? 320 : 390, height: 540, direction: selected() === "rtl" ? "rtl" : direction() }}>
        <MobileWalkthroughScreen
          testID="mobile-walkthrough"
          directory={walkthroughMobileDirectory}
          target={walkthroughMobileTarget}
          revision={selected()}
          visible
          subtitle={mobileWalkthroughSubtitle(selected())}
          review={review()}
          walkthroughState={{
            reviewedPaths: reviewed(),
            totalFileCount: entry().result?.hunks.length ?? 0,
            toggleFileReviewed: (id: string) => reviewed.set(toggle(reviewed(), id)),
            collapsedStopIds: collapsed(),
            toggleStopCollapsed: (id: string) => collapsed.set(toggle(collapsed(), id)),
            expandStop: (id: string) => collapsed.set(new Set([...collapsed()].filter((stop) => stop !== id))),
            allStopsCollapsed: allCollapsed(),
            toggleAllStopsCollapsed: () => {
              const collapse = !allCollapsed();
              collapsed.set(collapse ? new Set(view()?.stops.map(({ stop }) => stop.id)) : new Set());
              probe(collapse ? "collapsed" : "expanded")();
            },
          }}
          commentOrigin={{ kind: "working-tree" }}
          blockedText={{
            title: t("walkthrough.blocked.serverUnsupported.title"),
            description: t("walkthrough.blocked.serverUnsupported.description"),
          }}
          onBack={() => {
            probe("back")();
            result.set("Back to Changes");
          }}
        />
      </View>
      {result() ? <Text testID="mobile-walkthrough-result">{result()}</Text> : null}
    </View>
  );
}
