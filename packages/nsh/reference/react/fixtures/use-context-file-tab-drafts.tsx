import * as React from "react";

import { useContextFileTabDrafts } from "@/components/layout/useContextFileTabDrafts";
import { discardFileDrafts, keepFileDraft, registerFileDraftAutoSaver, settlePendingDraftClose, useFileDraftsStore } from "@/lib/fileDrafts";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useUIStore } from "@/stores/useUIStore";

import {
  contextFileTabDraftsStates, fixtureDirectory, fixturePanels, markID, rowID,
  type ContextFileTabDraftsState,
} from "../../../src/ui/use-context-file-tab-drafts.states";
import { Tag } from "./tag";

function Frame({ state }: { state: ContextFileTabDraftsState }) {
  const { id, width, direction, props } = state;
  const { t } = useI18n();
  const directory = fixtureDirectory(id);
  const tabs = useUIStore((store) => store.contextPanelByDirectory[directory]?.tabs ?? props.tabs);
  const { unsavedMark, closeTabsKeepingDrafts } = useContextFileTabDrafts(props.withoutDirectory ? "" : directory, tabs);
  const canClose = props.withoutDirectory || tabs.some((tab) => props.closeIds.includes(tab.id));

  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      {tabs.map((tab) => (
        <div key={tab.id} data-testid={rowID(tab.id)} className="flex h-6 items-center">
          <Tag id={markID(tab.id)}>{unsavedMark(tab)}</Tag>
          <span className="text-[13px] leading-[18px]">{tab.label}</span>
        </div>
      ))}
      <button
        type="button"
        data-testid={`${id}-close`}
        className="flex h-7 w-36 items-center justify-center rounded-md bg-muted hover:bg-interactive-hover active:bg-interactive-active disabled:opacity-50"
        aria-label={t("contextPanel.tab.menu.close")}
        disabled={!canClose}
        onClick={() => closeTabsKeepingDrafts(props.closeIds)}
      >
        <span className="text-[13px] leading-[18px]">{t("contextPanel.tab.menu.close")}</span>
      </button>
    </div>
  );
}

export function ContextFileTabDraftsFixture() {
  const params = new URLSearchParams(location.search);
  const requestedState = params.get("state") ?? location.hash.slice(1);
  const arabic = params.get("locale") === "ar";
  const selected = contextFileTabDraftsStates.find(({ id }) => id === requestedState);
  const [states] = React.useState(() => selected ? [selected] : contextFileTabDraftsStates);
  const [ready, setReady] = React.useState(false);

  React.useLayoutEffect(() => {
    const { contextPanelByDirectory } = useUIStore.getState();
    const { drafts } = useFileDraftsStore.getState();
    useUIStore.setState({ contextPanelByDirectory: fixturePanels(states) });
    for (const { props } of states) {
      for (const path of props.draftPaths) keepFileDraft(path, { draft: "edit", lineEnding: "\n" });
    }
    const autosavedPaths = new Set(states.flatMap(({ props }) => props.guard === "save" ? props.draftPaths : []));
    const unregister = registerFileDraftAutoSaver(async (path) => {
      if (!autosavedPaths.has(path)) return false;
      discardFileDrafts([path]);
      return true;
    });
    setReady(true);
    return () => {
      unregister();
      settlePendingDraftClose();
      useFileDraftsStore.setState({ drafts });
      useUIStore.setState({ contextPanelByDirectory });
    };
  }, [states]);

  React.useEffect(() => {
    if (arabic) void useI18nStore.getState().setLocale("ar");
  }, [arabic]);

  return (
    <I18nProvider>
      <div className="inline-flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {ready && states.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
