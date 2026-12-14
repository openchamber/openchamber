import { cleanup, signal, View } from "nsh";
import type { SourceControlEmptyMutationResult, SourceControlMutationReceipt } from "@/lib/api/types";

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
  const tracker = (): TrackerItemRead => ({
    kind: "tracker", item: state.rtl ? { ...fixtureTrackerItem, title: "محاذاة عنوان الإعدادات مع الحفاظ على الإجراءات السريعة" } : fixtureTrackerItem,
    refresh: async () => probe("tracker-refresh")(),
    refreshFromHost: async () => probe("tracker-refresh-host")(),
  });
  const repository = (): TrackerItemRead => ({
    kind: "repository",
    reference: state.variant === "repository-linked" ? { ...fixturePull, linked: true } : fixturePull,
    readDirectory: fixtureDirectory,
    context: fixtureContext,
    detail: { status: "ready", value: fixtureDetail },
    refresh: async () => probe("repository-refresh")(),
  });
  const mutation = async (): Promise<SourceControlMutationReceipt<SourceControlEmptyMutationResult>> => ({
    status: "succeeded",
    actor: { provider: "github", instance: "github.com", providerAccountId: "fixture" },
    target: { repositoryId: "fixture", bindingRevision: 1, primaryRemote: "origin", project: { id: "app", owner: "acme", name: "app" }, number: 42 },
    replayed: false,
    result: {},
  });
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
          directory={fixtureDirectory}
          panelDirectory={fixturePanel}
          tabId={fixtureTab}
          url={state.url}
          foreign={state.variant === "repository-foreign"}
          visible
          read={read()}
          openExternal={(url) => probe(`browser:${url}`)()}
          settleRequest={probe("settled")}
          openTrackerItem={(url, directory) => probe(`item:${url}:${directory}`)()}
          sourceControl={{
            issueUpdate: mutation, changeRequestUpdate: mutation, discussionUpdate: mutation,
            issueCommentUpdate: mutation, changeRequestCommentUpdate: mutation, discussionCommentUpdate: mutation,
            issueCommentDelete: mutation, changeRequestCommentDelete: mutation, discussionCommentDelete: mutation,
            refreshProviderReads: async (context, scope) => probe(`refresh:${context.provider}:${context.instance}:${"item" in scope ? scope.item.number : "lists"}`)(),
          }}
        /> : null}
      </View>
    </View>
  );
}

export function TrackerItemViewFixture() {
  return <Fixture state={trackerItemViewStates[0]} />;
}

export const trackerItemViewFixtures = trackerItemViewStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
