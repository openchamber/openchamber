import * as React from "react";

import { SettingsMachineMark, SettingsMachinePicker, SettingsNavGroup } from "@/components/sections/shared/SettingsTargetPicker";
import { I18nProvider } from "@/lib/i18n";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { selectSettingsTarget } from "@/lib/settings/machine-target";

import {
  settingsTargetPickerChoices,
  settingsTargetPickerNodes,
  settingsTargetPickerSettingsMachineMarkStates,
  settingsTargetPickerSettingsMachinePickerStates,
  settingsTargetPickerSettingsNavGroupStates,
} from "../../../src/ui/settings-target-picker.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

let prepared = false;

function prepareStores() {
  if (prepared) return;
  prepared = true;
  useNodesStore.setState({ nodes: new Map(settingsTargetPickerNodes.map((node) => [node.id, node])), loaded: false });
  for (const area of ["opencode", "library", "usage"] as const) {
    selectSettingsTarget(area, settingsTargetPickerChoices[area], null);
  }
}

const ITEM_IDS = ["local", ...settingsTargetPickerNodes.map((node) => node.id)];

let lastPicker: string | null = null;

function rememberPicker(event: Event) {
  const target = event.target instanceof Element ? event.target.closest('[data-testid$="-picker"]') : null;
  const id = target?.getAttribute("data-testid");
  if (id) lastPicker = id;
}

function tagParts(root: HTMLElement) {
  for (const { id } of settingsTargetPickerSettingsNavGroupStates) {
    const group = root.querySelector(`[data-testid="${id}"]`);
    group?.firstElementChild?.setAttribute("data-testid", `${id}-header`);
    group?.querySelector("button")?.setAttribute("data-testid", `${id}-picker`);
  }
  if (!lastPicker) return;
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${lastPicker}-tooltip`);
  root.querySelectorAll('[data-slot="dropdown-menu-radio-item"]').forEach((item, index) => {
    const value = ITEM_IDS[index];
    if (value) item.setAttribute("data-testid", `${lastPicker}-item-${value}`);
  });
}

export function SettingsTargetSelectionProviderFixture() {
  prepareStores();
  React.useLayoutEffect(() => {
    document.addEventListener("pointerover", rememberPicker, true);
    document.addEventListener("pointerdown", rememberPicker, true);
    document.addEventListener("focusin", rememberPicker, true);
    return () => {
      document.removeEventListener("pointerover", rememberPicker, true);
      document.removeEventListener("pointerdown", rememberPicker, true);
      document.removeEventListener("focusin", rememberPicker, true);
    };
  }, []);
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {settingsTargetPickerSettingsMachinePickerStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <Tag id={`${id}-picker`}>
                <SettingsMachinePicker area={props.area} />
              </Tag>
            </div>
          </div>
        ))}
        {settingsTargetPickerSettingsMachineMarkStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <Tag id={`${id}-mark`}>
                <SettingsMachineMark machine={props.machine} />
              </Tag>
            </div>
          </div>
        ))}
        {settingsTargetPickerSettingsNavGroupStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SettingsNavGroup group={props.group} first={props.first} mobile={props.mobile}>
                <div>{props.children}</div>
              </SettingsNavGroup>
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
