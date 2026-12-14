import { computed, effect, platform, untracked } from "nsh";

import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";

import { track } from "../../state/bind";
import { SnippetsPage } from "../../ui/snippets-page";
import { SnippetsSidebar } from "../../ui/snippets-sidebar";
import { settingsTargetHost } from "./settings-target";

const pointerFine = platform.idiom !== "phone" && platform.idiom !== "pad";

function settingsSnippetsStore() {
  const host = settingsTargetHost("library");
  const store = computed(() => {
    host.target();
    return getSettingsSnippetsStore();
  });
  return { ...host, store };
}

export function SnippetsPageHost(props: { testID?: string }) {
  const { store, target, vscode } = settingsSnippetsStore();
  return <SnippetsPage testID={props.testID} store={store()} projectScopeAvailable={vscode || Boolean(target().directory)} />;
}

export function SnippetsSidebarHost(props: { onItemSelect?: () => void }) {
  const { store, projectSelector, dialog } = settingsSnippetsStore();
  const state = computed(() => track(store()));
  const loadSnippets = computed(() => state().loadSnippets);
  effect(() => {
    const load = loadSnippets();
    untracked(() => void load());
  });
  return (
    <>
      <SnippetsSidebar
        onItemSelect={props.onItemSelect}
        snippets={state().snippets}
        selectedSnippetName={state().selectedSnippetName}
        hasUnsavedChanges={Boolean(state().editorDraft) || state().hasUnsavedChanges}
        host={state()}
        projectSelector={projectSelector()}
        finePointer={pointerFine}
        hoverCapable={pointerFine}
      />
      {dialog}
    </>
  );
}
