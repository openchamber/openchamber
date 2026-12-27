import { host, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { Button } from "../../src/ui/button";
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
} from "../../src/ui/settings-section";
import {
  SETTINGS_FIXTURE_ANCHORS,
  SETTINGS_NEW_ANCHORS,
  SETTINGS_VSCODE_CONTEXT,
  SETTINGS_VSCODE_UNAVAILABLE_ANCHORS,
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
} from "../../src/ui/settings-section.states";
import { probe } from "../probe";

const label = (id: string, text: string | undefined) => (text === undefined ? undefined : <Text testID={id}>{text}</Text>);

const isAvailable = (availability: Availability) => (anchorId: string) =>
  SETTINGS_FIXTURE_ANCHORS.includes(anchorId) && !(availability === "vscode" && SETTINGS_VSCODE_UNAVAILABLE_ANCHORS.includes(anchorId));

const isNew = (anchorId: string) => SETTINGS_NEW_ANCHORS.includes(anchorId);

function Frame(props: { id: string; width: number; direction: Direction; availability: Availability; children: JSX.Element }) {
  return (
    <View testID={`${props.id}-frame`} class="@container" style={{ width: props.width, direction: props.direction }}>
      <View testID={`${props.id}-before`} />
      {props.availability === "none" ? (
        props.children
      ) : (
        <SettingsAvailabilityProvider
          value={props.availability === "web" ? SETTINGS_WEB_CONTEXT : SETTINGS_VSCODE_CONTEXT}
          isSettingsAnchorAvailable={isAvailable(props.availability)}
          isNewSetting={isNew}
        >
          {props.children}
        </SettingsAvailabilityProvider>
      )}
    </View>
  );
}

function CheckboxRowState(props: { state: SettingsCheckboxRowState }) {
  const { id, props: initial } = props.state;
  const checked = signal(initial.checked);
  return (
    <SettingsCheckboxRow
      testID={id}
      checked={checked()}
      onChange={(next) => {
        probe(`${id}:${next}`)();
        checked.set(next);
      }}
      label={initial.label}
      description={initial.description}
      disabled={initial.disabled}
      ariaLabel={initial.ariaLabel}
      settingsItem={initial.settingsItem}
      labelAccessory={initial.labelAccessory === undefined ? undefined : <SettingsBadge testID={`${id}-accessory`}>{initial.labelAccessory}</SettingsBadge>}
      info={initial.info}
      footer={label(`${id}-footer-text`, initial.footer)}
    />
  );
}

function RadioOptionState(props: { state: SettingsRadioOptionState }) {
  const { id, props: initial } = props.state;
  const selected = signal(initial.selected);
  return (
    <SettingsRadioOption
      testID={id}
      selected={selected()}
      onSelect={() => {
        probe(`${id}:select`)();
        selected.set(true);
      }}
      label={initial.label}
      description={initial.description}
      ariaLabel={initial.ariaLabel}
      disabled={initial.disabled}
    />
  );
}

function RadioGroupState(props: { state: SettingsRadioGroupState }) {
  const { id, props: initial } = props.state;
  const value = signal(initial.value);
  return (
    <SettingsRadioGroup testID={id} accessibilityLabel={initial["aria-label"]}>
      {initial.options.map((option) => (
        <SettingsRadioOption
          testID={`${id}-${option.value}`}
          selected={value() === option.value}
          onSelect={() => {
            probe(`${id}:${option.value}`)();
            value.set(option.value);
          }}
          label={option.label}
          ariaLabel={option.label}
        />
      ))}
    </SettingsRadioGroup>
  );
}

function ChipGroupState(props: { state: SettingsChipGroupState }) {
  const { id, props: initial } = props.state;
  const value = signal(initial.value);
  return (
    <SettingsChipGroup
      testID={id}
      value={value()}
      accessibilityLabel={initial["aria-label"]}
      onChange={(next) => {
        probe(`${id}:${next}`)();
        value.set(next);
      }}
      options={initial.options.map((option) => ({
        value: option.value,
        label: option.label,
        disabled: option.disabled,
        tooltip: label(`${id}-${option.value}-tooltip`, option.tooltip),
      }))}
    />
  );
}

function KeyboardFixture() {
  const [checkbox] = settingsCheckboxRowStates;
  const radio = settingsRadioOptionStates[1];
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View style={{ width: 320 }}>
        <CheckboxRowState state={{ ...checkbox, id: "kb-checkbox" }} />
        <CheckboxRowState state={{ ...settingsCheckboxRowStates[3], id: "kb-disabled" }} />
        <RadioOptionState state={{ ...radio, id: "kb-radio" }} />
        <ChipGroupState state={{ ...settingsChipGroupStates[0], id: "kb-chips" }} />
      </View>
    </View>
  );
}

function LockingFixture() {
  const [checkbox] = settingsCheckboxRowStates;
  const checked = signal(true);
  const locked = signal(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View style={{ width: 320 }}>
        <CheckboxRowState state={{ ...checkbox, id: "lock-before" }} />
        <SettingsCheckboxRow
          testID="lock"
          label="Locks while it saves"
          checked={checked()}
          disabled={locked()}
          onChange={(next: boolean) => {
            probe(`lock:${next}`)();
            checked.set(next);
            locked.set(true);
            setTimeout(() => {
              locked.set(false);
              void Promise.resolve().then(() => locked.set(true));
            }, 500);
            setTimeout(() => locked.set(false), 1_000);
          }}
        />
        <RadioOptionState state={{ ...settingsRadioOptionStates[1], id: "lock-after" }} />
      </View>
    </View>
  );
}

export function SettingsSectionFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.interactive === "keyboard") return <KeyboardFixture />;
  if (host.params.interactive === "locking") return <LockingFixture />;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {settingsBadgeStates.map((state) => (
        <Frame {...state}>
          <View class="flex flex-row">
            <SettingsBadge testID={state.id}>{state.props.children}</SettingsBadge>
          </View>
        </Frame>
      ))}
      {settingsNewBadgeStates.map((state) => (
        <Frame {...state}>
          <View class="flex flex-row">
            <SettingsNewBadge testID={state.id} items={state.props.items} />
          </View>
        </Frame>
      ))}
      {settingsAnchorGateStates.map((state) => (
        <Frame {...state}>
          <SettingsAnchorGate id={state.props.id}>
            <Text testID={state.id}>{state.props.children}</Text>
          </SettingsAnchorGate>
        </Frame>
      ))}
      {settingsSectionStates.map((state) => (
        <Frame {...state}>
          <SettingsSection
            testID={state.id}
            title={state.props.title}
            description={state.props.description}
            titleAccessory={state.props.titleAccessory === undefined ? undefined : <SettingsBadge testID={`${state.id}-accessory`}>{state.props.titleAccessory}</SettingsBadge>}
            info={state.props.info}
            headerAction={
              state.props.headerAction === undefined ? undefined : (
                <Button testID={`${state.id}-action-button`} variant="outline" size="sm" label={state.props.headerAction} onPress={probe(`${state.id}:action`)} />
              )
            }
            divider={state.props.divider}
            settingsItem={state.props.settingsItem}
          >
            <Text testID={`${state.id}-body`}>{state.props.children}</Text>
          </SettingsSection>
        </Frame>
      ))}
      {settingsTwoColumnStates.map((state) => (
        <Frame {...state}>
          <SettingsTwoColumn testID={state.id}>
            {state.props.children.map((child, index) => (
              <Text testID={`${state.id}-item-${index}`}>{child}</Text>
            ))}
          </SettingsTwoColumn>
        </Frame>
      ))}
      {settingsGroupTitleStates.map((state) => (
        <Frame {...state}>
          <SettingsGroupTitle testID={state.id} as={state.props.as}>
            {state.props.children}
          </SettingsGroupTitle>
        </Frame>
      ))}
      {settingsControlGroupStates.map((state) => (
        <Frame {...state}>
          <SettingsControlGroup
            testID={state.id}
            title={state.props.title}
            description={state.props.description}
            info={state.props.info}
            settingsItem={state.props.settingsItem}
          >
            <Text testID={`${state.id}-body`}>{state.props.children}</Text>
          </SettingsControlGroup>
        </Frame>
      ))}
      {settingsStackedFieldStates.map((state) => (
        <Frame {...state}>
          <SettingsStackedField
            testID={state.id}
            label={state.props.label}
            description={state.props.description}
            info={state.props.info}
            descriptionPlacement={state.props.descriptionPlacement}
            settingsItem={state.props.settingsItem}
          >
            <Text testID={`${state.id}-body`}>{state.props.children}</Text>
          </SettingsStackedField>
        </Frame>
      ))}
      {settingsFieldRowStates.map((state) => (
        <Frame {...state}>
          <SettingsFieldRow
            testID={state.id}
            label={state.props.label}
            description={state.props.description}
            info={state.props.info}
            settingsItem={state.props.settingsItem}
            labelAccessory={state.props.labelAccessory === undefined ? undefined : <SettingsBadge testID={`${state.id}-accessory`}>{state.props.labelAccessory}</SettingsBadge>}
            alignEnd={state.props.alignEnd}
          >
            <Text testID={`${state.id}-body`}>{state.props.children}</Text>
          </SettingsFieldRow>
        </Frame>
      ))}
      {settingsInsetStates.map((state) => (
        <Frame {...state}>
          <SettingsInset testID={state.id} settingsItem={state.props.settingsItem}>
            <Text testID={`${state.id}-body`}>{state.props.children}</Text>
          </SettingsInset>
        </Frame>
      ))}
      {settingsCheckboxRowStates.map((state) => (
        <Frame {...state}>
          <CheckboxRowState state={state} />
        </Frame>
      ))}
      {settingsRadioOptionStates.map((state) => (
        <Frame {...state}>
          <RadioOptionState state={state} />
        </Frame>
      ))}
      {settingsRadioGroupStates.map((state) => (
        <Frame {...state}>
          <RadioGroupState state={state} />
        </Frame>
      ))}
      {settingsChipGroupStates.map((state) => (
        <Frame {...state}>
          <ChipGroupState state={state} />
        </Frame>
      ))}
    </View>
  );
}
