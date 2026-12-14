import * as React from "react";

import {
  SettingsAnchorGate,
  SettingsAvailabilityProvider,
  SettingsBadge,
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsControlGroup,
  SettingsFieldRow,
  SettingsGroupTitle,
  SettingsInset,
  SettingsNewBadge,
  SettingsRadioGroup,
  SettingsRadioOption,
  SettingsSection,
  SettingsStackedField,
  SettingsTwoColumn,
} from "@/components/sections/shared/SettingsSection";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { resetNewSettingsBadgeCacheForTests } from "@/lib/settings/newSettings";
import { SETTINGS_ANCHOR_PAGES } from "@/lib/settings/search";

import {
  SETTINGS_NEW_ANCHORS,
  SETTINGS_VSCODE_CONTEXT,
  SETTINGS_WEB_CONTEXT,
  settingsAnchorGateStates,
  settingsBadgeStates,
  settingsCheckboxRowStates,
  settingsChipGroupStates,
  settingsControlGroupStates,
  settingsFieldRowStates,
  settingsGroupTitleStates,
  settingsInsetStates,
  settingsNewBadgeStates,
  settingsRadioGroupStates,
  settingsRadioOptionStates,
  settingsSectionStates,
  settingsStackedFieldStates,
  settingsTwoColumnStates,
  type Availability,
  type Direction,
  type SettingsCheckboxRowState,
  type SettingsChipGroupState,
  type SettingsRadioGroupState,
  type SettingsRadioOptionState,
} from "../../../src/ui/settings-section.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const NEW_BADGE_SEEN_KEY = "openchamber.settings.newBadgeSeen.v1";

localStorage.setItem(NEW_BADGE_SEEN_KEY, JSON.stringify([...SETTINGS_ANCHOR_PAGES.keys()].filter((id) => !SETTINGS_NEW_ANCHORS.includes(id))));
resetNewSettingsBadgeCacheForTests();

const NEW_TEXT = "new";

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);
const children = (element: Element | null | undefined) => (element ? [...element.children] : []);
const has = (element: Element, className: string) => element.classList.contains(className);

function tagBadges(row: Element | undefined, id: string) {
  for (const child of children(row)) {
    if (child.tagName === "SPAN" && child.querySelector("[data-testid]") === null) set(child, child.textContent === NEW_TEXT ? `${id}-new` : `${id}-accessory`);
    if (child.tagName === "BUTTON") set(child, `${id}-info`);
  }
}

function stateRoot(root: HTMLElement, id: string) {
  return root.querySelector(`[data-testid="${id}-frame"]`)?.children[1];
}

function tagSection(root: HTMLElement, id: string) {
  const section = stateRoot(root, id);
  if (!section) return;
  set(section, id);
  const parts = children(section);
  const content = parts[parts.length - 1];
  set(content, `${id}-content`);
  if (parts.length < 2) return;
  const header = parts[0];
  set(header, `${id}-header`);
  const [left, action] = children(header);
  if (action) set(action, `${id}-action`);
  for (const child of children(left)) {
    if (has(child, "flex-wrap")) {
      set(child, `${id}-title-row`);
      set(child.querySelector(":scope > h2"), `${id}-title`);
      tagBadges(child, id);
    } else {
      set(child, `${id}-description`);
    }
  }
}

function tagControlGroup(root: HTMLElement, id: string) {
  const group = stateRoot(root, id);
  if (!group) return;
  set(group, id);
  const parts = children(group);
  set(parts[parts.length - 1], `${id}-content`);
  if (parts.length < 2) return;
  set(parts[0], `${id}-header`);
  for (const child of children(parts[0])) {
    if (child.tagName === "P") {
      set(child, `${id}-description`);
      continue;
    }
    set(child, `${id}-title-row`);
    set(child.firstElementChild, `${id}-title`);
    tagBadges(child, id);
  }
}

function tagStackedField(root: HTMLElement, id: string) {
  const field = stateRoot(root, id);
  if (!field) return;
  set(field, id);
  const [header, control, after] = children(field);
  set(header, `${id}-header`);
  set(control, `${id}-control`);
  if (after) set(after, `${id}-description`);
  const [labelRow, before] = children(header);
  set(labelRow, `${id}-label-row`);
  set(labelRow?.firstElementChild, `${id}-label`);
  tagBadges(labelRow, id);
  if (before) set(before, `${id}-description`);
}

function tagFieldRow(root: HTMLElement, id: string) {
  const row = stateRoot(root, id);
  if (!row) return;
  set(row, id);
  const [labelColumn, control] = children(row);
  set(labelColumn, `${id}-label-column`);
  set(control, `${id}-control`);
  const [labelRow, description] = children(labelColumn);
  set(labelRow, `${id}-label-row`);
  set(labelRow?.firstElementChild, `${id}-label`);
  tagBadges(labelRow, id);
  if (description) set(description, `${id}-description`);
}

function tagCheckboxRow(root: HTMLElement, id: string) {
  const outer = stateRoot(root, id);
  if (!outer) return;
  set(outer, id);
  let row: Element = outer;
  if (outer.getAttribute("role") !== "button") {
    const [inner, footer] = children(outer);
    row = inner;
    set(row, `${id}-row`);
    set(footer, `${id}-footer`);
  }
  set(row.querySelector('[role="checkbox"]'), `${id}-checkbox`);
  const column = row.lastElementChild;
  const [labelRow, description] = children(column);
  set(labelRow, `${id}-label-row`);
  set(labelRow?.firstElementChild, `${id}-label`);
  tagBadges(labelRow, id);
  if (description) set(description, `${id}-description`);
}

function tagRadioOption(option: Element | undefined, id: string) {
  if (!option) return;
  set(option, id);
  set(option.querySelector('[role="radio"]'), `${id}-radio`);
  const [label, description] = children(option.lastElementChild);
  set(label, `${id}-label`);
  if (description) set(description, `${id}-description`);
}

function tagChips(root: HTMLElement, state: SettingsChipGroupState) {
  const group = stateRoot(root, state.id);
  if (!group) return;
  set(group, state.id);
  for (const option of state.props.options) {
    const chip = [...group.querySelectorAll("button")].find((button) => button.textContent === option.label);
    set(chip, `${state.id}-chip-${option.value}`);
    if (option.disabled && option.tooltip) set(chip?.parentElement, `${state.id}-chip-${option.value}-trigger`);
  }
}

function tag(root: HTMLElement) {
  for (const { id } of settingsBadgeStates) set(stateRoot(root, id)?.firstElementChild, id);
  for (const { id } of settingsNewBadgeStates) set(stateRoot(root, id)?.firstElementChild, id);
  for (const { id } of settingsSectionStates) tagSection(root, id);
  for (const { id } of settingsTwoColumnStates) set(stateRoot(root, id), id);
  for (const { id } of settingsGroupTitleStates) set(stateRoot(root, id), id);
  for (const { id } of settingsControlGroupStates) tagControlGroup(root, id);
  for (const { id } of settingsStackedFieldStates) tagStackedField(root, id);
  for (const { id } of settingsFieldRowStates) tagFieldRow(root, id);
  for (const { id } of settingsInsetStates) set(stateRoot(root, id), id);
  for (const { id } of settingsCheckboxRowStates) tagCheckboxRow(root, id);
  for (const { id } of settingsRadioOptionStates) tagRadioOption(stateRoot(root, id), id);
  for (const state of settingsRadioGroupStates) {
    const group = stateRoot(root, state.id);
    set(group, state.id);
    children(group).forEach((option, index) => tagRadioOption(option, `${state.id}-${state.props.options[index].value}`));
  }
  for (const state of settingsChipGroupStates) tagChips(root, state);
}

function Frame({ id, width, direction, availability, children: content }: { id: string; width: number; direction: Direction; availability: Availability; children: React.ReactNode }) {
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, containerType: "inline-size" }}>
      <div data-testid={`${id}-before`} />
      {availability === "none" ? (
        content
      ) : (
        <SettingsAvailabilityProvider value={availability === "web" ? SETTINGS_WEB_CONTEXT : SETTINGS_VSCODE_CONTEXT}>{content}</SettingsAvailabilityProvider>
      )}
    </div>
  );
}

const text = (id: string, value: string | undefined) => (value === undefined ? undefined : <span data-testid={id}>{value}</span>);

function CheckboxRowState({ state }: { state: SettingsCheckboxRowState }) {
  const { id, props } = state;
  const [checked, setChecked] = React.useState(props.checked);
  return (
    <SettingsCheckboxRow
      checked={checked}
      onChange={setChecked}
      label={props.label}
      description={props.description}
      disabled={props.disabled}
      ariaLabel={props.ariaLabel}
      settingsItem={props.settingsItem}
      labelAccessory={props.labelAccessory === undefined ? undefined : <SettingsBadge>{props.labelAccessory}</SettingsBadge>}
      info={props.info}
      footer={text(`${id}-footer-text`, props.footer)}
    />
  );
}

function RadioOptionState({ state }: { state: SettingsRadioOptionState }) {
  const { props } = state;
  const [selected, setSelected] = React.useState(props.selected);
  return (
    <SettingsRadioOption
      selected={selected}
      onSelect={() => setSelected(true)}
      label={props.label}
      description={props.description}
      ariaLabel={props.ariaLabel}
      disabled={props.disabled}
    />
  );
}

function RadioGroupState({ state }: { state: SettingsRadioGroupState }) {
  const { props } = state;
  const [value, setValue] = React.useState(props.value);
  return (
    <SettingsRadioGroup aria-label={props["aria-label"]}>
      {props.options.map((option) => (
        <SettingsRadioOption key={option.value} selected={value === option.value} onSelect={() => setValue(option.value)} label={option.label} ariaLabel={option.label} />
      ))}
    </SettingsRadioGroup>
  );
}

function ChipGroupState({ state }: { state: SettingsChipGroupState }) {
  const { id, props } = state;
  const [value, setValue] = React.useState(props.value);
  return (
    <SettingsChipGroup
      value={value}
      aria-label={props["aria-label"]}
      onChange={setValue}
      options={props.options.map((option) => ({
        value: option.value,
        label: option.label,
        disabled: option.disabled,
        tooltip: text(`${id}-${option.value}-tooltip`, option.tooltip),
      }))}
    />
  );
}

export function SettingsSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {settingsBadgeStates.map((state) => (
            <Frame key={state.id} {...state}>
              <div style={{ display: "flex" }}>
                <SettingsBadge>{state.props.children}</SettingsBadge>
              </div>
            </Frame>
          ))}
          {settingsNewBadgeStates.map((state) => (
            <Frame key={state.id} {...state}>
              <div style={{ display: "flex" }}>
                <SettingsNewBadge items={state.props.items} />
              </div>
            </Frame>
          ))}
          {settingsAnchorGateStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsAnchorGate id={state.props.id}>
                <div data-testid={state.id}>{state.props.children}</div>
              </SettingsAnchorGate>
            </Frame>
          ))}
          {settingsSectionStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsSection
                title={state.props.title}
                description={state.props.description}
                titleAccessory={state.props.titleAccessory === undefined ? undefined : <SettingsBadge>{state.props.titleAccessory}</SettingsBadge>}
                info={state.props.info}
                headerAction={
                  state.props.headerAction === undefined ? undefined : (
                    <Button data-testid={`${state.id}-action-button`} variant="outline" size="sm">
                      {state.props.headerAction}
                    </Button>
                  )
                }
                divider={state.props.divider}
                settingsItem={state.props.settingsItem}
              >
                <div data-testid={`${state.id}-body`}>{state.props.children}</div>
              </SettingsSection>
            </Frame>
          ))}
          {settingsTwoColumnStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsTwoColumn>
                {state.props.children.map((child, index) => (
                  <div key={child} data-testid={`${state.id}-item-${index}`}>
                    {child}
                  </div>
                ))}
              </SettingsTwoColumn>
            </Frame>
          ))}
          {settingsGroupTitleStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsGroupTitle as={state.props.as}>{state.props.children}</SettingsGroupTitle>
            </Frame>
          ))}
          {settingsControlGroupStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsControlGroup title={state.props.title} description={state.props.description} info={state.props.info} settingsItem={state.props.settingsItem}>
                <div data-testid={`${state.id}-body`}>{state.props.children}</div>
              </SettingsControlGroup>
            </Frame>
          ))}
          {settingsStackedFieldStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsStackedField
                label={state.props.label}
                description={state.props.description}
                info={state.props.info}
                descriptionPlacement={state.props.descriptionPlacement}
                settingsItem={state.props.settingsItem}
              >
                <div data-testid={`${state.id}-body`}>{state.props.children}</div>
              </SettingsStackedField>
            </Frame>
          ))}
          {settingsFieldRowStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsFieldRow
                label={state.props.label}
                description={state.props.description}
                info={state.props.info}
                settingsItem={state.props.settingsItem}
                labelAccessory={state.props.labelAccessory === undefined ? undefined : <SettingsBadge>{state.props.labelAccessory}</SettingsBadge>}
                alignEnd={state.props.alignEnd}
              >
                <div data-testid={`${state.id}-body`}>{state.props.children}</div>
              </SettingsFieldRow>
            </Frame>
          ))}
          {settingsInsetStates.map((state) => (
            <Frame key={state.id} {...state}>
              <SettingsInset settingsItem={state.props.settingsItem}>
                <div data-testid={`${state.id}-body`}>{state.props.children}</div>
              </SettingsInset>
            </Frame>
          ))}
          {settingsCheckboxRowStates.map((state) => (
            <Frame key={state.id} {...state}>
              <CheckboxRowState state={state} />
            </Frame>
          ))}
          {settingsRadioOptionStates.map((state) => (
            <Frame key={state.id} {...state}>
              <RadioOptionState state={state} />
            </Frame>
          ))}
          {settingsRadioGroupStates.map((state) => (
            <Frame key={state.id} {...state}>
              <RadioGroupState state={state} />
            </Frame>
          ))}
          {settingsChipGroupStates.map((state) => (
            <Frame key={state.id} {...state}>
              <ChipGroupState state={state} />
            </Frame>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
