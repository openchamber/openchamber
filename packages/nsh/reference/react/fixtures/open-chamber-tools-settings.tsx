import { OpenChamberToolsSettings } from "@/components/sections/openchamber/OpenChamberToolsSettings";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  openChamberToolsSettingsStates,
  TOOLS_SETTINGS_IMAGE_MODELS,
  TOOLS_SETTINGS_ORGANIZATION,
  TOOLS_SETTINGS_UI_STATE,
  TOOLS_SETTINGS_WORKFLOW_POLICY,
} from "../../../src/ui/open-chamber-tools-settings.states";
import { Tagger } from "./tag";

const GROUPS = ["work", "chat", "knowledge"];

function tag(root: HTMLElement) {
  for (const { id } of openChamberToolsSettingsStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const section = frame?.querySelector(":scope > section");
    if (!frame || !section) continue;
    section.setAttribute("data-testid", id);
    const groups = section.lastElementChild?.children ?? [];
    for (let index = 0; index < groups.length && index < GROUPS.length; index += 1) {
      groups[index].setAttribute("data-testid", `${id}-group-${GROUPS[index]}`);
    }
    for (const item of section.querySelectorAll("[data-settings-item]")) {
      const name = `${id}-${(item.getAttribute("data-settings-item") ?? "").replace(/^sessions\./, "")}`;
      const toolSwitch = item.querySelector(':scope > [role="switch"]');
      if (toolSwitch) {
        item.parentElement?.setAttribute("data-testid", name);
        toolSwitch.setAttribute("data-testid", `${name}-switch`);
        continue;
      }
      item.setAttribute("data-testid", name);
      item.querySelector(':scope > [data-slot="select-trigger"]')?.setAttribute("data-testid", `${name}-select`);
      item.querySelector(':scope > [role="group"]')?.setAttribute("data-testid", `${name}-chips`);
      item.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${name}-checkbox`);
      for (const child of item.children) {
        if (child.tagName !== "BUTTON") continue;
        if (child.hasAttribute("data-testid")) continue;
        if (child.getAttribute("aria-label") === "More information") child.setAttribute("data-testid", `${name}-info`);
        else if (child.hasAttribute("aria-expanded")) child.setAttribute("data-testid", `${name}-trigger`);
        else if (!child.hasAttribute("role") && !child.hasAttribute("aria-label")) child.setAttribute("data-testid", `${name}-label`);
      }
    }
  }
}

let prepared = false;

function prepare() {
  if (prepared) return;
  prepared = true;
  useUIStore.setState(TOOLS_SETTINGS_UI_STATE);
  useEnterprisePolicyStore.setState({ organization: TOOLS_SETTINGS_ORGANIZATION, workflows: TOOLS_SETTINGS_WORKFLOW_POLICY });
  opencodeClient.listImageModels = async () => TOOLS_SETTINGS_IMAGE_MODELS;
}

export function OpenChamberToolsSettingsFixture() {
  prepare();
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {openChamberToolsSettingsStates.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <OpenChamberToolsSettings />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
