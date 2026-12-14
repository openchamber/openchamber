import { cleanup, computed, host, platform, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { select } from "../../src/state/bind";
import { useContextFileTabDrafts } from "../../src/ui/use-context-file-tab-drafts";
import type { ContextFileTabDraftsOptions } from "../../src/ui/use-context-file-tab-drafts";
import {
  contextFileTabDraftsStates, fixtureDirectory, fixturePanels, rowID,
  type ContextFileTabDraftsState,
} from "../../src/ui/use-context-file-tab-drafts.states";
import { probe } from "../probe";

function Frame({ state }: { state: ContextFileTabDraftsState }) {
  const { id, width, direction, props } = state;
  const directory = fixtureDirectory(id);
  const tabs = select(useUIStore, (store) => store.contextPanelByDirectory[directory]?.tabs ?? props.tabs);
  const draftPaths = signal(props.draftPaths);
  const guard: ContextFileTabDraftsOptions["closeFilesKeepingDrafts"] = props.guard && ((paths, close) => {
    probe(`${id}:guard:${paths.join(",")}`)();
    if (props.guard === "save") {
      void Promise.resolve().then(() => {
        draftPaths.set(draftPaths().filter((path) => !paths.includes(path)));
        close();
      });
    }
  });
  const tabDrafts = computed(() => useContextFileTabDrafts(
    props.withoutDirectory ? "" : directory,
    tabs(),
    host.params.withoutDraftOwner === "true"
      ? undefined
      : { hasFileDraft: (path) => draftPaths().includes(path), closeFilesKeepingDrafts: guard },
  ));
  const canClose = () => props.withoutDirectory || tabs().some((tab) => props.closeIds.includes(tab.id));

  cleanup(useUIStore.subscribe((next, previous) => {
    if (next.contextPanelByDirectory[directory]?.tabs !== previous.contextPanelByDirectory[directory]?.tabs) {
      probe(`${id}:closed`)();
    }
  }));

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {tabs().map((tab) => (
        <View testID={rowID(tab.id)} class="h-6 flex-row items-center">
          {tabDrafts().unsavedMark(tab)}
          <Text class="text-[13px] leading-[18px]">{tab.label}</Text>
        </View>
      ))}
      <View
        testID={`${id}-close`}
        role="button"
        class="h-7 w-36 items-center justify-center rounded-md bg-muted hover:bg-interactive-hover active:bg-interactive-active disabled:opacity-50"
        accessibilityLabel={t("contextPanel.tab.menu.close")}
        disabled={!canClose()}
        accessibilityState={{ disabled: !canClose() }}
        onPress={() => {
          probe(`${id}:press`)();
          tabDrafts().closeTabsKeepingDrafts(props.closeIds);
        }}
      >
        <Text class="text-[13px] leading-[18px]">{t("contextPanel.tab.menu.close")}</Text>
      </View>
    </View>
  );
}

export function ContextFileTabDraftsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.locale === "ar") void showLocale("ar");
  const selected = contextFileTabDraftsStates.find(({ id }) => id === host.params.state);
  const states = selected ? [selected] : contextFileTabDraftsStates;
  useUIStore.setState({ contextPanelByDirectory: fixturePanels(states) });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <Frame state={state} />)}
    </View>
  );
}
