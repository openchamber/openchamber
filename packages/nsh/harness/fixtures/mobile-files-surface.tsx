import { cleanup, View } from "nsh";

import type { DirectoryListResult } from "@/lib/api/types";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";

import { MobileFilesSurface, type MobileFilesAPI } from "../../src/ui/mobile-files-surface";
import { showLocale } from "../../src/lib/i18n";
import {
  MOBILE_FILES_ENTRIES,
  MOBILE_FILES_LIST_ERROR,
  MOBILE_FILES_NO_DIRECTORY_ID,
  MOBILE_FILES_PREPARING_ID,
  MOBILE_FILES_ROOT,
  MOBILE_FILES_SRC_ENTRIES,
  MOBILE_FILES_TRANSLATED_ID,
  mobileFilesSearch,
  mobileFilesSurfaceStates,
  type MobileFilesSurfaceState,
} from "../../src/ui/mobile-files-surface.states";
import { probe } from "../probe";

function filesFor(state: MobileFilesSurfaceState): MobileFilesAPI {
  return {
    listDirectory: (directory, options): Promise<DirectoryListResult> => {
      probe(`${state.id}:list:${directory}`)();
      probe(`${state.id}:respect-gitignore:${options?.respectGitignore}`)();
      if (state.listing === "loading") return new Promise<DirectoryListResult>(() => {});
      if (state.listing === "error") return Promise.reject(new Error(MOBILE_FILES_LIST_ERROR));
      if (state.listing === "empty") return Promise.resolve({ directory, entries: [] });
      const entries = directory === MOBILE_FILES_ROOT ? MOBILE_FILES_ENTRIES : directory === `${MOBILE_FILES_ROOT}/src` ? MOBILE_FILES_SRC_ENTRIES : [];
      return Promise.resolve({ directory, entries });
    },
    search: ({ directory, query, maxResults }) => {
      probe(`${state.id}:search:${query}`)();
      probe(`${state.id}:search-scope:${directory}:${maxResults}`)();
      if (query === "pending") return new Promise(() => {});
      if (query === "failed") return Promise.reject(new Error("Search unavailable"));
      return Promise.resolve(mobileFilesSearch(query));
    },
  };
}

function Fixture({ states }: { states: readonly MobileFilesSurfaceState[] }) {
  const selected = () => useFilesViewTabsStore.getState().byRoot[MOBILE_FILES_ROOT]?.selectedPath ?? null;
  let previous = selected();
  cleanup(useFilesViewTabsStore.subscribe(() => {
    const next = selected();
    if (next === previous) return;
    previous = next;
    if (next) probe(`mobile-files-surface:select:${next}`)();
  }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <MobileFilesSurface
            testID={state.id}
            effectiveDirectory={MOBILE_FILES_ROOT}
            files={filesFor(state)}
            renderEditor={({ testID }) => <View testID={testID} class="h-full" />}
            onClose={state.closable ? probe(`${state.id}:close`) : undefined}
            copyTextToClipboard={async (path) => {
              probe(`${state.id}:copy:${path}`)();
              return { ok: true };
            }}
          />
        </View>
      ))}
    </View>
  );
}

export function MobileFilesSurfaceFixture() {
  return <Fixture states={mobileFilesSurfaceStates} />;
}

export function MobileFilesSurfaceTranslatedFixture() {
  void showLocale("ar");
  return <Fixture states={[{ id: MOBILE_FILES_TRANSLATED_ID, width: 290, height: 380, direction: "rtl", listing: "listed", closable: true }]} />;
}

export function MobileFilesSurfaceNoDirectoryFixture() {
  return <View testID={`${MOBILE_FILES_NO_DIRECTORY_ID}-frame`} class="h-[240px] w-[390px]">
    <MobileFilesSurface testID={MOBILE_FILES_NO_DIRECTORY_ID} />
  </View>;
}

export function MobileFilesSurfacePreparingFixture() {
  return <View testID={`${MOBILE_FILES_PREPARING_ID}-frame`} class="h-[240px] w-[390px]">
    <MobileFilesSurface testID={MOBILE_FILES_PREPARING_ID} draftSpace={{ kind: "preparing" }} />
  </View>;
}
