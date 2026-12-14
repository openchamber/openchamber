import * as React from "react";

import { CommandsSidebar } from "@/components/sections/commands/CommandsSidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { selectSettingsTarget, SettingsTargetSelection } from "@/lib/settings/machine-target";
import { useCommandsStore } from "@/stores/useCommandsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSkillsStore, type DiscoveredSkill } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { COMMANDS_UNIT, commandsState, OTHER_PROJECT, PROJECT, SKILL_NAMES } from "../../../src/ui/commands-sidebar.states";
import { Tagger } from "./tag";

const state = commandsState(new URLSearchParams(location.search).get("unit"));
const directory = state.noProject ? null : PROJECT.path;
const skills: DiscoveredSkill[] = SKILL_NAMES.map(({ name }) => ({ id: name, name, path: `/work/tools/${name}`, scope: "project", source: "opencode" }));

function TagControls() {
  const { t } = useI18n();
  const active = React.useRef<string | null>(null);
  const tagParts = React.useCallback((root: HTMLElement) => {
    const sidebar = root.querySelector(`[data-testid="${COMMANDS_UNIT}"]`);
    if (!sidebar) return;
    const tag = (node: Element | null | undefined, name: string) => node?.setAttribute("data-testid", `${COMMANDS_UNIT}-${name}`);
    tag(sidebar.querySelector('[data-settings-item="commands.create"]'), "create");
    tag(sidebar.querySelector("input"), "search");
    for (const button of sidebar.querySelectorAll("button")) {
      const title = button.firstElementChild?.firstElementChild?.textContent?.trim();
      if (!title?.startsWith("/")) continue;
      const name = title.slice(1);
      const row = button.parentElement?.parentElement;
      tag(button, `${name}-select`);
      tag(row, name);
      const more = button.nextElementSibling;
      tag(more, `${name}-more`);
      row?.setAttribute("data-command-fixture", name);
    }
  }, []);
  React.useLayoutEffect(() => {
    const names = new Map([
      [t("settings.common.actions.rename"), "rename"], [t("settings.common.actions.duplicate"), "duplicate"],
      [t("settings.common.actions.delete"), "delete"], [t("settings.common.actions.reset"), "reset"],
    ]);
    const capture = (event: Event) => {
      if (event.target instanceof Element) active.current = event.target.closest("[data-command-fixture]")?.getAttribute("data-command-fixture") ?? active.current;
    };
    const tag = (node: Element | null | undefined, name: string) => node?.setAttribute("data-testid", `${COMMANDS_UNIT}-${name}`);
    const observer = new MutationObserver(() => {
      for (const item of document.querySelectorAll('[role="menuitem"]')) {
        const suffix = names.get(item.textContent?.trim() ?? "");
        if (suffix && active.current) tag(item, `${active.current}-menu-${suffix}`);
      }
      const dialog = document.querySelector('[data-slot="dialog-content"]');
      if (!dialog) return;
      const name = dialog.querySelector("input") ? "rename" : "confirm";
      tag(dialog, name);
      tag(dialog.querySelector("input"), "rename-field");
      const actions = dialog.querySelectorAll('[data-slot="dialog-footer"] button');
      tag(actions[0], `${name}-cancel`);
      tag(actions[1], `${name}-action`);
    });
    document.addEventListener("contextmenu", capture, true);
    document.addEventListener("click", capture, true);
    document.addEventListener("keydown", capture, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.removeEventListener("contextmenu", capture, true);
      document.removeEventListener("click", capture, true);
      document.removeEventListener("keydown", capture, true);
    };
  }, [t]);
  return <Tagger apply={tagParts} />;
}

function wrapSidebar(width: number, children: React.ReactNode) {
  return <div data-testid={COMMANDS_UNIT} dir={state.locale === "ar" ? "rtl" : "ltr"} className="bg-background" style={{ width, height: 440 }}>{children}</div>;
}

export function CommandsSidebarFixture() {
  const [ready, setReady] = React.useState(false);
  const [release, setRelease] = React.useState<(() => void) | null>(null);
  const [selectedDirectory, setDirectory] = React.useState(directory);
  React.useLayoutEffect(() => {
    const commands = useCommandsStore.getState();
    const projects = useProjectsStore.getState();
    const storedSkills = useSkillsStore.getState();
    const priorMobile = useUIStore.getState().isMobile;
    const surface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.mobile ? "mobile" : "desktop";
    useUIStore.setState({ isMobile: state.mobile === true });
    useProjectsStore.setState({ projects: state.noProject ? [] : [PROJECT, OTHER_PROJECT], activeProjectId: state.noProject ? null : PROJECT.id });
    selectSettingsTarget("opencode", null, directory);
    const key = directory ?? "__default__";
    useCommandsStore.setState({
      selectedCommandName: state.selected ?? null,
      commandsByDirectory: { [key]: state.commands },
      loadCommands: async () => true,
      createCommand: async (config) => {
        if (state.fail === "create") return false;
        useCommandsStore.setState((store) => ({ commandsByDirectory: { ...store.commandsByDirectory, [key]: [...(store.commandsByDirectory[key] ?? []), config] } }));
        return true;
      },
      deleteCommand: async (name) => {
        if (state.hold) await new Promise<void>((resolve) => setRelease(() => resolve));
        if (state.fail === "delete") return false;
        if (name !== "init" && name !== "review") useCommandsStore.setState((store) => ({ commandsByDirectory: { ...store.commandsByDirectory, [key]: (store.commandsByDirectory[key] ?? []).filter((command) => command.name !== name) } }));
        return true;
      },
    });
    useSkillsStore.setState({ skillsByDirectory: { [key]: skills }, loadSkills: async () => true });
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = surface;
      useUIStore.setState({ isMobile: priorMobile });
      useProjectsStore.setState(projects);
      useCommandsStore.setState(commands);
      useSkillsStore.setState(storedSkills);
      selectSettingsTarget("opencode", null, null);
    };
  }, []);
  if (!ready) return null;
  return (
    <ThemeSystemProvider><I18nProvider><TooltipProvider>
      <SettingsDirectoryContext.Provider value={selectedDirectory}>
        <SettingsTargetSelection.Provider value={(area, machine, next) => { selectSettingsTarget(area, machine, next); setDirectory(next); }}>
          <TagControls />
          {wrapSidebar(state.width ?? 300, <>
            {state.hold ? <button type="button" data-testid="commands-release" disabled={!release} onClick={() => { release?.(); setRelease(null); }}>Finish write</button> : null}
            <CommandsSidebar />
          </>)}
          <Toaster />
        </SettingsTargetSelection.Provider>
      </SettingsDirectoryContext.Provider>
    </TooltipProvider></I18nProvider></ThemeSystemProvider>
  );
}
