import { useLayoutEffect, useState } from "react";

import { SkillsSidebar } from "@/components/sections/skills/SkillsSidebar";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { useI18n } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSkillsStore } from "@/stores/useSkillsStore";

import { skillsSidebarStates } from "../../../src/ui/skills-sidebar.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

function Frame({ state }: { state: (typeof skillsSidebarStates)[number] }) {
  const { id, width, height, direction } = state;
  const { t } = useI18n();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!container) return;
    let activeRow: string | null = null;
    const mark = () => {
      const tag = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", `${id}-${suffix}`);
      const sidebar = container.querySelector(`[data-testid="${id}"]`);
      if (!sidebar) return;
      tag(sidebar.firstElementChild, "header");
      tag(sidebar.querySelector('[data-settings-item="skills.create"]'), "create");
      tag(sidebar.querySelector(`input[aria-label="${CSS.escape(t("settings.common.sidebar.searchPlaceholder"))}"]`), "search");
      tag(sidebar.querySelector("p.py-6"), "no-matches");
      for (const button of sidebar.querySelectorAll("button")) {
        const skill = state.skills.find(({ name }) => button.firstElementChild?.firstElementChild?.textContent === name);
        if (skill) {
          const row = button.parentElement?.parentElement;
          tag(row, `skill-${skill.name}-context`);
          tag(button, `skill-${skill.name}-select`);
          tag(row?.querySelector('[data-slot="dropdown-menu-trigger"]'), `skill-${skill.name}-menu`);
        }
      }
      const dialog = container.querySelector('[data-slot="dialog-content"]');
      const title = dialog?.querySelector("h2")?.textContent;
      const mode = title === t("settings.skills.sidebar.deleteDialog.title") ? "delete" : "rename";
      if (dialog) tag(dialog, `${mode}-dialog`);
      tag(dialog?.querySelector("input"), "rename-input");
      for (const button of dialog?.querySelectorAll("button") ?? []) {
        const text = button.textContent;
        if (text === t("settings.common.actions.cancel")) tag(button, `${mode}-cancel`);
        if (text === t(mode === "delete" ? "settings.common.actions.delete" : "settings.common.actions.rename")) tag(button, `${mode}-confirm`);
      }
      if (!activeRow) return;
      const menu = container.querySelector('[data-slot="dropdown-menu-content"]');
      for (const item of menu?.querySelectorAll('[role="menuitem"]') ?? []) {
        const label = item.textContent?.trim();
        if (label === t("settings.common.actions.rename")) tag(item, `skill-${activeRow}-rename`);
        if (label === t("settings.common.actions.duplicate")) tag(item, `skill-${activeRow}-duplicate`);
        if (label === t("settings.common.actions.delete")) tag(item, `skill-${activeRow}-delete`);
      }
    };
    const activated = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const row = event.target.closest('[data-testid$="-select"], [data-testid$="-context"], [data-testid$="-menu"]');
      const testID = row?.getAttribute("data-testid");
      if (testID) activeRow = testID.slice(`${id}-skill-`.length).replace(/-(select|context|menu)$/, "");
    };
    const observer = new MutationObserver(mark);
    observer.observe(container, { subtree: true, childList: true });
    container.addEventListener("pointerdown", activated, true);
    container.addEventListener("contextmenu", activated, true);
    container.addEventListener("keydown", activated, true);
    mark();
    return () => {
      observer.disconnect();
      container.removeEventListener("pointerdown", activated, true);
      container.removeEventListener("contextmenu", activated, true);
      container.removeEventListener("keydown", activated, true);
    };
  }, [container, id, state.skills, t]);
  return (
    <div ref={setContainer} data-testid={`${id}-frame`} dir={direction} style={{ width, height, position: "relative", transform: "translateZ(0)" }}>
      {container ? (
        <OverlayContainerContext.Provider value={container}>
          <SettingsDirectoryContext.Provider value={state.directory}>
            <Tag id={id}><SkillsSidebar /></Tag>
          </SettingsDirectoryContext.Provider>
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function SkillsSidebarFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request.toString(), location.href).pathname;
      if (path === "/api/config/skill-mcp") return new Promise(() => undefined);
      return originalFetch(request, init);
    };
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useSkillsStore.setState({
      selectedSkillName: "new-skill",
      skillsByDirectory: Object.fromEntries(skillsSidebarStates.map(({ directory, skills }) => [directory, skills])),
      policiesByDirectory: Object.fromEntries(skillsSidebarStates.map(({ directory, policies }) => [directory, policies])),
      loadSkills: async () => true,
      deleteSkill: async (name, directory) => {
        const options = skillsSidebarStates.find((state) => state.directory === directory)?.options;
        if (options?.delete === "pending") return new Promise(() => undefined);
        if (options?.delete === "fail" || !directory) return false;
        useSkillsStore.setState((store) => ({ skillsByDirectory: { ...store.skillsByDirectory, [directory]: (store.skillsByDirectory[directory] ?? []).filter((skill) => skill.name !== name) } }));
        return true;
      },
      renameSkill: async (name, next, directory) => {
        if (!directory || skillsSidebarStates.find((state) => state.directory === directory)?.options.rename === "fail") return false;
        useSkillsStore.setState((store) => ({ skillsByDirectory: { ...store.skillsByDirectory, [directory]: (store.skillsByDirectory[directory] ?? []).map((skill) => skill.name === name ? { ...skill, name: next } : skill) } }));
        return true;
      },
      getSkillDetail: async (name, directory) => skillsSidebarStates.find((state) => state.directory === directory)?.options.duplicate === "fail" ? null : {
        name, sources: { md: { exists: true, path: `/skills/${name}/SKILL.md`, dir: `/skills/${name}`, fields: ["description"], supportingFiles: [] } },
      },
    });
    setReady(true);
    return () => { window.fetch = originalFetch; };
  }, []);
  return (
    <LogoProviders>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        {ready ? skillsSidebarStates.map((state) => <Frame key={state.id} state={state} />) : null}
      </div>
    </LogoProviders>
  );
}
