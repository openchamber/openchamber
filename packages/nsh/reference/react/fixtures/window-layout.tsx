import * as React from "react";
import { OpenCode } from "@opencode/client";

import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { FireworksProvider } from "@/contexts/FireworksContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { windowLayoutStates } from "../../../src/ui/window-layout.states";
import { Tagger } from "./tag";

type State = typeof windowLayoutStates[number];
const directory = "/fixture";
const sdk = OpenCode.make({ baseUrl: "http://fixture.test", fetch: () => new Promise<Response>(() => {}) });
const apis = createWebAPIs();
const WindowLayout = React.lazy(async () => ({ default: (await import("@/components/layout/WindowLayout")).WindowLayout }));

function Fixture({ state }: { state: State }) {
  React.useState(() => {
    const url = new URL(location.href);
    if (state.context) url.searchParams.set("contextWindow", "fixture-owner");
    else url.searchParams.delete("contextWindow");
    history.replaceState(history.state, "", url);
    useDirectoryStore.setState({ currentDirectory: directory });
    useProjectsStore.setState({ projects: [], activeProjectId: null, hasServerSnapshot: true });
    if (state.rtl) useI18nStore.getState().setLocale("ar");
  });
  const tag = React.useCallback((root: HTMLElement) => {
    const layout = root.querySelector(".main-content-safe-area");
    layout?.setAttribute("data-testid", state.context ? "context-layout" : "main-layout");
  }, [state.context]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <SyncProvider sdk={sdk} directory={directory}>
          <RuntimeAPIContext.Provider value={apis}>
            <FireworksProvider>
              <TooltipProvider>
                <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width, height: "100dvh" }}>
                  <React.Suspense fallback={null}><WindowLayout /></React.Suspense>
                </div>
                <Tagger apply={tag} />
              </TooltipProvider>
            </FireworksProvider>
          </RuntimeAPIContext.Provider>
        </SyncProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function WindowLayoutFixture() {
  return <Fixture state={windowLayoutStates[0]} />;
}

export const windowLayoutVariants = windowLayoutStates.slice(1).map((state) => (
  [`window-layout-${state.id}`, () => <Fixture state={state} />] as const
));
