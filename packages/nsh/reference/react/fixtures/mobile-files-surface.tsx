import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileFilesSurface } from "@/apps/MobileFilesSurface";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { DirectoryListResult } from "@/lib/api/types";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { noteSpaceCreationRequest } from "@/lib/spaces/space-creation-requests";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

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
} from "../../../src/ui/mobile-files-surface.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://files.test", fetch: () => new Promise<Response>(() => {}) });

function apisFor(state: MobileFilesSurfaceState) {
  const web = createWebAPIs();
  return {
    ...web,
    files: {
      ...web.files,
      listDirectory: (directory: string): Promise<DirectoryListResult> => {
        if (state.listing === "loading") return new Promise<DirectoryListResult>(() => {});
        if (state.listing === "error") return Promise.reject(new Error(MOBILE_FILES_LIST_ERROR));
        if (state.listing === "empty") return Promise.resolve({ directory, entries: [] });
        const entries = directory === MOBILE_FILES_ROOT ? MOBILE_FILES_ENTRIES : directory === `${MOBILE_FILES_ROOT}/src` ? MOBILE_FILES_SRC_ENTRIES : [];
        return Promise.resolve({ directory, entries });
      },
      search: ({ query }: { query: string }) => {
        if (query === "pending") return new Promise<ReturnType<typeof mobileFilesSearch>>(() => {});
        if (query === "failed") return Promise.reject(new Error("Search unavailable"));
        return Promise.resolve(mobileFilesSearch(query));
      },
    },
  };
}

const LABELS = new Map([
  ["Refresh files", "refresh"],
  ["Upload files", "upload"],
  ["Close", "close"],
]);

const tagParts = (root: HTMLElement) => {
  for (const frame of root.querySelectorAll<HTMLElement>('[data-mobile-files-fixture]')) {
    const id = frame.dataset.mobileFilesFixture;
    const unit = frame.firstElementChild;
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    if (id) unit.setAttribute("data-testid", id);
    const header = unit.querySelector(":scope > header");
    tag(header, "file-header");
    tag(header?.querySelector("button"), "file-back");
    tag(header?.querySelector("h2"), "file-title");
    const top = unit.querySelector(":scope > .shrink-0");
    tag(top?.firstElementChild, "search");
    tag(top?.querySelector("input"), "search-input");
    for (const button of top?.firstElementChild?.querySelectorAll("button[aria-label]") ?? []) {
      const part = LABELS.get(button.getAttribute("aria-label") ?? "");
      if (part) tag(button, part);
    }
    tag(top?.querySelector(":scope > button"), "back");
    const list = unit.lastElementChild;
    tag(list, "list");
    const rows = [...(list?.querySelectorAll("button.min-h-11") ?? [])];
    const searching = Boolean(top?.querySelector("input")?.value.trim());
    rows.forEach((row, index) => {
      const part = searching ? `result-${index}` : `row-${index}`;
      tag(row, part);
      const texts = row.querySelectorAll(":scope > span");
      tag(texts[0], `${part}-name`);
      tag(texts[1], `${part}-meta`);
    });
    const state = list?.querySelector(".max-w-sm")?.parentElement;
    tag(state, "state");
    const empty = [...(list?.querySelectorAll("div.text-center") ?? [])].find((element) => !element.querySelector("*"));
    tag(empty, "empty");
  }
};

function StateFixture({ state }: { state: MobileFilesSurfaceState }) {
  const [apis] = useState(() => apisFor(state));
  return (
    <RuntimeAPIContext.Provider value={apis}>
      <MobileFilesSurface onClose={state.closable ? () => undefined : undefined} />
    </RuntimeAPIContext.Provider>
  );
}

export function MobileFilesSurfaceFixture() {
  return <Fixture states={mobileFilesSurfaceStates} />;
}

export function MobileFilesSurfaceTranslatedFixture() {
  useState(() => { void useI18nStore.getState().setLocale("ar"); });
  return <Fixture states={[{ id: MOBILE_FILES_TRANSLATED_ID, width: 290, height: 380, direction: "rtl", listing: "listed", closable: true }]} />;
}

function Fixture({ states, root = MOBILE_FILES_ROOT, preparing = false }: {
  states: readonly MobileFilesSurfaceState[];
  root?: string;
  preparing?: boolean;
}) {
  useState(() => {
    useContextWindowStore.setState({ followedDirectory: root || null });
    useDirectoryStore.setState({ currentDirectory: root });
    const requestId = "fixture-preparing-request";
    if (preparing) noteSpaceCreationRequest(requestId, "fixture-space");
    useSessionUIStore.setState((state) => ({
      currentSessionId: null,
      newSessionDraft: { ...state.newSessionDraft, open: preparing, pendingWorktreeRequestId: preparing ? requestId : null },
    }));
    return null;
  });
  return (
    <SyncProvider sdk={sdk} directory={MOBILE_FILES_ROOT}>
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={tagParts} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {states.map((state) => (
              <div key={state.id} dir={state.direction} data-mobile-files-fixture={state.id} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
                <StateFixture state={state} />
              </div>
            ))}
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}

export function MobileFilesSurfaceNoDirectoryFixture() {
  return <Fixture root="" states={[{ id: MOBILE_FILES_NO_DIRECTORY_ID, width: 390, height: 240, direction: "ltr", listing: "empty", closable: false }]} />;
}

export function MobileFilesSurfacePreparingFixture() {
  return <Fixture preparing states={[{ id: MOBILE_FILES_PREPARING_ID, width: 390, height: 240, direction: "ltr", listing: "loading", closable: false }]} />;
}
