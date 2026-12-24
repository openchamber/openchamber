import { cleanup, signal, View } from "nsh";

import type { ReferencePickerItem } from "@/components/references/referencePickerItems";

import { probe } from "../probe";
import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { TrackerItemView, type TrackerItemRead } from "../../src/ui/tracker-item-view";
import { fixtureContext, fixtureDetail, fixtureDirectory, fixturePanel, fixturePull, fixtureTab, fixtureTrackerItem, repositoryFailure, trackerFailure, trackerItemViewStates, type TrackerViewState } from "../../src/ui/tracker-item-view.states";

function Fixture({ state }: { state: TrackerViewState }) {
  const localized = signal(!state.rtl);
  if (state.rtl) {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((ready) => { if (active) localized.set(ready); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  const failureCleared = signal(false);
  const retry = () => { probe("retry")(); failureCleared.set(true); };
  const noop = () => {};
  const idle = { status: "idle" } as const;
  const tracker = (): TrackerItemRead => {
    const value = state.rtl ? { ...fixtureTrackerItem, title: "محاذاة عنوان الإعدادات مع الحفاظ على الإجراءات السريعة" } : fixtureTrackerItem;
    const item: ReferencePickerItem = { source: "tracker", provider: value.provider, item: value };
    return { kind: "item", source: {
      browser: { previewKey: "tracker" },
      preview: {
        item, directory: null, pullStatus: idle, trackerDetail: { status: "ready", value }, repositoryDetail: idle, now: Date.now(),
        onRefresh: async () => probe("tracker-refresh-host")(),
      },
      controls: { actions: { item, project: null, context: null, onChanged: noop, worktreeAvailable: false }, trackerStatus: { item: value, onChanged: noop } },
    } };
  };
  const repository = (): TrackerItemRead => {
    const linked = state.variant === "repository-linked";
    const reference = linked ? { ...fixturePull, linked: true as const } : fixturePull;
    const item: ReferencePickerItem = { source: "repository", reference };
    const context = linked ? { ...fixtureContext, linked: true as const } : fixtureContext;
    const write = { context: fixtureContext, onChanged: noop };
    return { kind: "item", source: {
      browser: { previewKey: "repository" },
      preview: {
        item, directory: fixtureDirectory, pullStatus: idle, trackerDetail: idle, repositoryDetail: { status: "ready", value: fixtureDetail }, now: Date.now(),
        onOpenStackLayer: noop, onRefresh: async () => probe("repository-refresh")(),
        onSaveText: linked ? undefined : async () => {}, commentActions: linked ? undefined : { update: async () => {}, remove: async () => {} },
      },
      controls: {
        actions: { item, project: null, context, onChanged: noop, worktreeAvailable: false, stack: null, branchWriteAccess: true },
        checks: { pull: reference, context },
        pullLinks: {
          pull: reference, project: { id: "", path: fixtureDirectory }, repository: fixtureDirectory, context,
          projectOwnsDirectory: () => state.variant !== "repository-foreign", currentDirectory: fixturePanel, writeAccess: true,
        },
        ...(linked ? undefined : {
          stateMenu: { item, ...write, writeAccess: true },
          labels: { reference, ...write },
          reviewers: { pull: reference, detail: { status: "ready", value: fixtureDetail } as const, ...write },
          reply: { reference, context: fixtureContext, onRefresh: noop },
        }),
      },
    } };
  };
  const read = (): TrackerItemRead => {
    switch (state.variant) {
      case "unknown": return { kind: "unavailable" };
      case "tracker-disconnected": case "repository-missing": return { kind: "unavailable", shouldFallBack: true };
      case "tracker-loading": case "repository-loading": return { kind: "loading" };
      case "tracker-failed": return failureCleared() ? tracker() : { kind: "failed", message: trackerFailure, retry, shouldFallBack: true };
      case "repository-error": return failureCleared() ? repository() : { kind: "failed", message: repositoryFailure, retry };
      case "discovery-failed": return failureCleared() ? repository() : { kind: "failed", message: t("gitView.empty.discoverFailed"), retry };
      case "tracker-ready": case "tracker-rtl": return tracker();
      default: return repository();
    }
  };
  return (
    <View testID="fixture" class="items-start bg-background p-4">
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: 560, direction: state.rtl ? "rtl" : "ltr" }}>
        {() => localized() ? <TrackerItemView
          testID={state.id}
          panelDirectory={fixturePanel}
          tabId={fixtureTab}
          url={state.url}
          read={read()}
          openExternal={(url) => probe(`browser:${url}`)()}
          settleRequest={probe("settled")}
        /> : null}
      </View>
    </View>
  );
}

export function TrackerItemViewFixture() {
  return <Fixture state={trackerItemViewStates[0]} />;
}

export const trackerItemViewFixtures = trackerItemViewStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
