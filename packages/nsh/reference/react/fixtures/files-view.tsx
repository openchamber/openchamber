import * as React from "react";

import { OpenCode } from "@opencode/client";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { FilesView } from "@/components/views/FilesView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { FILE, FILES_UNIT, filesState, READ_ERROR, ROOT, TEXT } from "../../../src/ui/files-view.states";
import { Tagger } from "./tag";

const state = filesState(new URLSearchParams(location.search).get("unit"));
const sdk = OpenCode.make({ baseUrl: "https://files-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });

function Fixture() {
  return <I18nProvider><LocalizedFixture /></I18nProvider>;
}

function LocalizedFixture() {
  const { t } = useI18n();
  const retry = React.useRef(0);
  const created = React.useRef<{ path: string; name: string; isDirectory: boolean }[]>([]);
  const [apis] = React.useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      files: {
        ...web.files,
        readFile: async (path: string) => {
          if (state.loading) return new Promise<never>(() => undefined);
          if (state.error) throw new Error(READ_ERROR);
          return { path, content: TEXT };
        },
        statFile: async (path: string) => ({ path, isFile: path === FILE.path, size: TEXT.length, mtimeMs: 1 }),
        readFileBinary: undefined,
        listDirectory: async (directory: string) => {
          if (state.treeError && retry.current++ === 0) throw new Error(READ_ERROR);
          return { directory, entries: [{ path: FILE.path, name: FILE.name, isDirectory: false }, ...created.current] };
        },
        createFile: async (path: string) => {
          created.current.push({ path, name: path.split("/").at(-1) ?? path, isDirectory: false });
          return { success: true, path };
        },
        createDirectory: async (path: string) => {
          created.current.push({ path, name: path.split("/").at(-1) ?? path, isDirectory: true });
          return { success: true, path };
        },
        search: async () => [{ path: FILE.path }],
        writeFile: async (path: string) => ({ success: true, path }),
      },
    };
  });
  const clickOpened = React.useRef(false);
  const tagParts = React.useCallback((root: HTMLElement) => {
    const scope = root.querySelector("[data-find-surface]");
    scope?.setAttribute("data-testid", FILES_UNIT);
    if (!scope) return;
    const editor = scope.querySelector(".cm-editor");
    editor?.setAttribute("data-testid", `${FILES_UNIT}-source`);
    const search = scope.querySelector("input");
    if (state.mobile) search?.setAttribute("data-testid", `${FILES_UNIT}-tree-search`);
    const tree = scope.querySelector("ul[role=list], ul");
    if (state.mobile && tree) tree.setAttribute("data-testid", `${FILES_UNIT}-tree-list`);
    if (tree && search instanceof HTMLInputElement && search.value.trim()) {
      const results = tree.querySelectorAll("li > button");
      results.forEach((button, index) => button.setAttribute("data-testid", `${FILES_UNIT}-tree-result-${index}`));
    }
    const retry = [...(tree?.querySelectorAll("button") ?? [])].find((button) => button.textContent === t("filesView.tree.actions.refreshTitle"));
    retry?.setAttribute("data-testid", `${FILES_UNIT}-tree-retry`);
    const label = [...scope.querySelectorAll("span, button")].find((node) => node.textContent === FILE.name);
    const row = label?.closest("[role=button],button") ?? label?.parentElement;
    if (row && state.mobile) row.setAttribute("data-testid", `${FILES_UNIT}-tree-row-${FILE.path}`);
    if (row && state.reopen && !clickOpened.current && row instanceof HTMLElement) {
      clickOpened.current = true;
      row.click();
    }
  }, [t]);
  return (
    <RuntimeAPIContext.Provider value={apis}>
      <SyncProvider sdk={sdk} directory={ROOT}>
        <ChatColumnSessionContext.Provider value={{ sessionId: "ses_files_fixture", directory: ROOT }}>
          <ThemeSystemProvider><TooltipProvider>
            <Tagger apply={tagParts} />
            <div className="bg-background" style={{ width: state.width ?? 680, height: 460 }} dir={state.locale === "ar" ? "rtl" : "ltr"}>
              <FilesView visible={state.visible} />
            </div>
          </TooltipProvider></ThemeSystemProvider>
        </ChatColumnSessionContext.Provider>
      </SyncProvider>
    </RuntimeAPIContext.Provider>
  );
}

export function FilesViewFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const before = useFilesViewTabsStore.getState().byRoot;
    const priorDirectory = useContextWindowStore.getState().followedDirectory;
    const priorSurface = window.__OPENCHAMBER_SURFACE__;
    const wasMobile = useUIStore.getState().isMobile;
    window.__OPENCHAMBER_SURFACE__ = state.mobile ? "mobile" : "desktop";
    useUIStore.setState({ isMobile: state.mobile === true });
    useContextWindowStore.setState({ followedDirectory: ROOT });
    useFilesViewTabsStore.setState({ byRoot: {} });
    if (state.selected) {
      useFilesViewTabsStore.getState().addOpenPath(ROOT, FILE.path);
      useFilesViewTabsStore.getState().setSelectedPath(ROOT, FILE.path);
    }
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = priorSurface;
      useUIStore.setState({ isMobile: wasMobile });
      useContextWindowStore.setState({ followedDirectory: priorDirectory });
      useFilesViewTabsStore.setState({ byRoot: before });
    };
  }, []);
  return ready ? <Fixture /> : null;
}
