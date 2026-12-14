import { useLayoutEffect, useState } from "react";

import { InstallSkillDialog } from "@/components/sections/skills/catalog/InstallSkillDialog";
import { CatalogStoreContext } from "@/components/sections/skills/catalog/settingsCatalogStore";
import { SKILL_LOCATION_OPTIONS } from "@/components/sections/skills/skillLocations";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { createSkillsCatalogStore } from "@/stores/useSkillsCatalogStore";

import { INSTALL_SKILL_FRAME, INSTALL_SKILL_UNIT, installSkillState, installSkillUnits } from "../../../src/ui/install-skill-dialog.states";

type State = ReturnType<typeof installSkillState>;

function tagParts(frame: HTMLElement, state: State) {
  const set = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", `${INSTALL_SKILL_UNIT}${suffix}`);
  const [dialog, conflicts] = frame.querySelectorAll('[data-slot="dialog-content"]');
  set(dialog, "");
  set(conflicts, "-conflicts-popup");
  set(frame.querySelector('[data-slot="dialog-overlay"]'), "-backdrop");
  for (const part of ["title", "description", "close"]) {
    set(dialog?.querySelector(`[data-slot="dialog-${part}"]`), `-${part}`);
  }
  const buttons = dialog?.querySelectorAll('[data-slot="dialog-footer"] button');
  set(buttons?.[0], "-cancel");
  set(buttons?.[1], "-install");
  const triggers = dialog?.querySelectorAll('[data-slot="select-trigger"]');
  set(triggers?.[0], "-destination");
  set(triggers?.[1], "-project");
  const fields = dialog?.querySelector('[data-slot="dialog-header"]')?.nextElementSibling;
  set(fields?.querySelector(".typography-micro"), "-warnings");
  if (triggers?.[1] || fields?.querySelector(".typography-meta")) set(fields?.children[1], "-project-field");

  const isProject = triggers?.[1]?.getAttribute("aria-expanded") === "true";
  const isDestination = triggers?.[0]?.getAttribute("aria-expanded") === "true";
  if (isProject || isDestination) {
    const values = isProject ? state.projects?.map(({ id }) => id) ?? [] : SKILL_LOCATION_OPTIONS.map(({ value }) => value);
    document.querySelectorAll('[data-slot="select-content"][data-open] [data-slot="select-item"]').forEach((item, index) => {
      if (values[index]) set(item, `-${isProject ? "project" : "destination"}-item-${values[index]}`);
    });
  }
  document.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", "toast-1");
  const fixture = document.getElementById("fixture");
  if (fixture) {
    for (const portal of [...document.body.children]) {
      if (portal !== fixture && portal.querySelector('[data-testid^="install-skill-dialog-"]')) fixture.append(portal);
    }
  }
}

export function InstallSkillDialogFixture() {
  const [state] = useState(() => installSkillState(new URLSearchParams(location.search).get("unit") ?? INSTALL_SKILL_UNIT));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.open);
  const [ready, setReady] = useState(false);
  const [catalog] = useState(() => createSkillsCatalogStore(() => null, true));
  useLayoutEffect(() => {
    const projects = state.projects ?? [];
    useProjectsStore.setState({ projects, activeProjectId: state.activeProjectId ?? null, manualProjectOrder: projects.map(({ id }) => id) });
    useSessionDisplayStore.setState({ projectSortOrder: "manual" });
    catalog.setState({
      isInstalling: state.isInstalling ?? false,
      installSkills: async (request) => request.conflictDecisions ? { ok: true } : state.response ?? { ok: true },
      loadSource: async () => true,
    });
    if (state.locale === "en") setReady(true);
    else void useI18nStore.getState().setLocale(state.locale).then((loaded) => setReady(loaded));
  }, [catalog, state]);
  useLayoutEffect(() => {
    if (!frame) return;
    const update = () => tagParts(frame, state);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-expanded", "data-open"] });
    update();
    return () => observer.disconnect();
  }, [frame, state]);
  return (
    <div
      ref={setFrame}
      data-testid={!state.open || state.items.length === 0 ? `${INSTALL_SKILL_UNIT}-frame` : undefined}
      dir={state.locale === "ar" ? "rtl" : "ltr"}
      style={{ position: "relative", transform: "translateZ(0)", ...INSTALL_SKILL_FRAME, width: state.width }}
    >
      {frame && ready ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <CatalogStoreContext.Provider value={catalog}>
              <SettingsDirectoryContext.Provider value={state.settings?.directory}>
                <InstallSkillDialog open={open} onOpenChange={setOpen} items={state.items} />
              </SettingsDirectoryContext.Provider>
            </CatalogStoreContext.Provider>
          </OverlayContainerContext.Provider>
          <Toaster />
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const installSkillFixtures = installSkillUnits.map((id) => [id, InstallSkillDialogFixture] as const);
