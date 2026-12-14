import * as React from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsWindow } from "@/components/views/SettingsWindow";
import { useSettingsOverlayContainer } from "@/components/views/settingsOverlayContainer";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { settingsWindowStates } from "../../../src/ui/settings-window.states";
import { LogoProviders } from "./openchamber-logo";

type State = typeof settingsWindowStates[number];
const sdk = OpenCode.make({ baseUrl: "http://settings.test", fetch: () => new Promise<Response>(() => {}) });
const apis = createWebAPIs();

function FixtureContent({ state }: { state: State }) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const overlay = React.useRef<HTMLDivElement>(null);
  const rtl = "rtl" in state;
  React.useLayoutEffect(() => {
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useUIStore.setState({ settingsPage: "general", isMobile: "narrow" in state });
    if (rtl) useI18nStore.getState().setLocale("ar");
    if ("overlay" in state) useSettingsOverlayContainer.setState({ container: overlay.current });
    setOpen(state.open);
    return () => useSettingsOverlayContainer.setState({ container: null });
  }, [rtl, state]);
  React.useLayoutEffect(() => {
    const tag = () => {
      const description = [...document.querySelectorAll('[role="dialog"]')].find((el) => el.querySelector("[data-settings-view]"));
      description?.setAttribute("data-testid", "settings-window");
      description?.querySelector("[data-settings-search]")?.setAttribute("data-testid", "settings-search");
      const close = [...description?.querySelectorAll("button") ?? []].find((button) => button.getAttribute("aria-label") === t("settings.view.actions.closeSettings"));
      close?.setAttribute("data-testid", "settings-close");
      document.querySelector('[data-open][data-slot="dialog-backdrop"]')?.setAttribute("data-testid", "settings-window-backdrop");
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [t]);
  React.useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "w") {
        event.preventDefault();
        window.dispatchEvent(new Event("openchamber:close-tab"));
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  return (
    <div dir={rtl ? "rtl" : "ltr"} style={{ width: "100%", height: "100%" }}>
      <Button data-testid="open-settings" onClick={() => setOpen(true)}>Open settings</Button>
      {"overlay" in state ? <div ref={overlay} data-testid="settings-overlay-host">Server unavailable</div> : null}
      <SettingsWindow open={open} onOpenChange={setOpen} />
    </div>
  );
}

function Fixture({ state }: { state: State }) {
  return (
    <LogoProviders>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={apis}>
          <SyncProvider sdk={sdk} directory="/fixture"><FixtureContent state={state} /></SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </LogoProviders>
  );
}

export function SettingsWindowFixture() {
  return <Fixture state={settingsWindowStates[0]} />;
}

export const settingsWindowVariants = settingsWindowStates.slice(1).map((state) => (
  [`settings-window-${state.id}`, () => <Fixture state={state} />] as const
));
