import { effect, signal, Text, View } from "nsh";
import type { DesktopSettings, DesktopWindowControlsPosition, DesktopWindowControlsStyle } from "@/lib/desktop";
import {
  CODE_FONT_OPTIONS, CODE_FONT_OPTION_MAP, CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT,
  fontOptionLabel, UI_FONT_OPTIONS, UI_FONT_OPTION_MAP, UI_FONT_WEIGHT_OPTIONS,
} from "@/lib/fontOptions";
import type { MonoFontOption, UiFontOption, UiFontWeight } from "@/lib/fontOptions";
import type { MobileKeyboardMode } from "@/lib/mobileKeyboardMode";
import { DEFAULT_EDITOR_FONT_SIZE, useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { NumberInput } from "./number-input/number-input";
import { Select } from "./select";
import {
  SettingsCheckboxRow, SettingsChipGroup, SettingsFieldRow, SettingsSection, SettingsStackedField, SettingsTwoColumn,
  SETTINGS_CONTROL_CLUSTER_CLASS, SETTINGS_FIELDS_STACK_CLASS, SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS, SETTINGS_NUMBER_STEPPER_ROW_CLASS, SETTINGS_NUMBER_UNIT_CLASS,
  SETTINGS_OPTION_STACK_CLASS, SETTINGS_SELECT_TRIGGER_CLASS,
} from "./settings-section";
import { ThemeAppearancePicker } from "./theme-appearance-picker";
import { label, locale, LOCALES, setLocale, t, translate } from "../lib/i18n";
import type { I18nKey, Locale } from "../lib/i18n";
import { select } from "../state/bind";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { shallow } from "../state/zustand-shallow";

export type VisibleSetting = "theme" | "windowControlsPosition" | "pwaInstallName" | "pwaOrientation" | "mobileKeyboardMode"
  | "timeFormat" | "weekStart" | "fontSize" | "terminalFontSize" | "editorFontSize" | "spacing" | "scrollbars"
  | "inputBarOffset" | "animatedActivityIndicators";

type Orientation = "system" | "portrait" | "landscape";
type TimeFormat = "auto" | "12h" | "24h";
type WeekStart = "auto" | "monday" | "sunday";
type Option<T extends string> = { value: T; key: I18nKey };

const TIME_FORMAT: readonly Option<TimeFormat>[] = [
  { value: "auto", key: "settings.openchamber.visual.option.timeFormat.auto.label" },
  { value: "24h", key: "settings.openchamber.visual.option.timeFormat.24h.label" },
  { value: "12h", key: "settings.openchamber.visual.option.timeFormat.12h.label" },
];
const WEEK_START: readonly Option<WeekStart>[] = [
  { value: "auto", key: "settings.openchamber.visual.option.weekStart.auto.label" },
  { value: "monday", key: "settings.openchamber.visual.option.weekStart.monday.label" },
  { value: "sunday", key: "settings.openchamber.visual.option.weekStart.sunday.label" },
];
const ORIENTATION: readonly Option<Orientation>[] = [
  { value: "system", key: "settings.openchamber.visual.option.pwaOrientation.system.label" },
  { value: "portrait", key: "settings.openchamber.visual.option.pwaOrientation.portrait.label" },
  { value: "landscape", key: "settings.openchamber.visual.option.pwaOrientation.landscape.label" },
];
const KEYBOARD: readonly Option<MobileKeyboardMode>[] = [
  { value: "native", key: "settings.openchamber.visual.option.mobileKeyboardMode.native.label" },
  { value: "resize-content", key: "settings.openchamber.visual.option.mobileKeyboardMode.resizeContent.label" },
];
const WINDOW_POSITION: readonly Option<DesktopWindowControlsPosition>[] = [
  { value: "left", key: "settings.openchamber.desktopNetwork.option.windowControlsLeft" },
  { value: "right", key: "settings.openchamber.desktopNetwork.option.windowControlsRight" },
];
const WINDOW_STYLE: readonly Option<DesktopWindowControlsStyle>[] = [
  { value: "classic", key: "settings.openchamber.desktopNetwork.option.windowControlsClassic" },
  { value: "traffic-lights", key: "settings.openchamber.desktopNetwork.option.windowControlsTrafficLights" },
];
const WEIGHT_KEYS = {
  regular: "settings.openchamber.visual.option.uiFontWeight.regular",
  balanced: "settings.openchamber.visual.option.uiFontWeight.balanced",
  strong: "settings.openchamber.visual.option.uiFontWeight.strong",
} satisfies Record<UiFontWeight, I18nKey>;

type FontValue = UiFontOption | MonoFontOption;
type FontOption = (typeof UI_FONT_OPTIONS)[number] | (typeof CODE_FONT_OPTIONS)[number];

export type OpenChamberVisualSettingsProps = {
  visibleSettings?: VisibleSetting[];
  isMobile?: boolean;
  isVSCode?: boolean;
  showWindowControlsPosition?: boolean;
  showPwaInstallName?: boolean;
  showPwaOrientation?: boolean;
  showMobileKeyboardMode?: boolean;
  webFontsBlocked?: boolean;
  animatedActivity?: { value: boolean; onChange: (enabled: boolean) => void };
  themeVariantTab?: "light" | "dark" | null;
  exportTheme?: (themeId: string) => Promise<void>;
  onThemeVariantTabChange?: (variant: "light" | "dark") => void;
  saveSettings?: (patch: Partial<DesktopSettings>) => void | Promise<void>;
  pwaAppName?: string;
  defaultPwaAppName?: string;
  pwaOrientation?: Orientation;
  applyInstallName?: (name: string) => string | Promise<string>;
  applyOrientation?: (orientation: Orientation) => Orientation | Promise<Orientation>;
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const selectOptions = <T extends string>(items: readonly Option<T>[]) => items.map(({ value, key }) => ({ value, title: translate(key) }));
const chips = <T extends string>(items: readonly Option<T>[]) => items.map(({ value, key }) => ({ value, label: translate(key) }));

function Reset(props: { name: string; disabled?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Button
      testID={props.testID} size="sm" variant="ghost" disabled={props.disabled}
      class={SETTINGS_ICON_BUTTON_CLASS} accessibilityLabel={props.name} onPress={props.onPress}
    >
      <Icon name="restart" class="size-4" />
    </Button>
  );
}

function NumberSetting(props: {
  label: string; inputLabel?: string; info?: string; settingsItem?: string; value: number; update: (value: number) => void;
  min: number; max: number; step: number; initial: number; unit: "%" | "px"; resetLabel: string;
  mobile: boolean; testID?: string;
}) {
  return (
    <SettingsStackedField label={props.label} info={props.info} settingsItem={props.settingsItem} controlClass="w-full">
      <View class={SETTINGS_NUMBER_STEPPER_ROW_CLASS}>
        <NumberInput
          testID={props.testID} value={props.value} onValueChange={props.update} min={props.min} max={props.max} step={props.step}
          label={props.inputLabel} inputClass={SETTINGS_NUMBER_INPUT_CLASS} mobile={props.mobile}
        />
        <Text class={SETTINGS_NUMBER_UNIT_CLASS}>{props.unit}</Text>
        <Reset testID={part(props.testID, "reset")} name={props.resetLabel} disabled={props.value === props.initial} onPress={() => props.update(props.initial)} />
      </View>
    </SettingsStackedField>
  );
}

function FontPicker(props: {
  label: string; selectLabel: string; resetLabel: string; value: FontValue; defaultValue: FontValue;
  options: readonly FontOption[]; onChange: (value: FontValue) => void; custom: string;
  onCustomChange: (value: string) => void; blocked: boolean; popupClass: string; settingsItem?: string; testID?: string;
}) {
  const customLabel = () => t("settings.openchamber.visual.field.customFont");
  const custom = () => props.value === CUSTOM_FONT_ID;
  return (
    <SettingsStackedField
      label={props.label} settingsItem={props.settingsItem} controlClass="w-full flex-wrap"
      description={custom() ? t("settings.openchamber.visual.field.customFontHint") : undefined} descriptionPlacement="after"
    >
      <Select
        testID={props.testID} label={props.selectLabel} value={props.value} triggerClass={SETTINGS_SELECT_TRIGGER_CLASS}
        popupClass={props.popupClass}
        options={[
          ...props.options.map((option) => ({ value: option.id, title: fontOptionLabel(option, translate) ?? option.id, disabled: props.blocked && Boolean(option.source) })),
          { value: CUSTOM_FONT_ID, title: customLabel() },
        ]}
        onValueChange={(value) => {
          const next = props.options.find((option) => option.id === value);
          if (value === CUSTOM_FONT_ID) props.onChange(CUSTOM_FONT_ID);
          else if (next && (!props.blocked || !next.source)) props.onChange(next.id);
        }}
        renderOption={(option) => <Text style={{ fontFamily: props.options.find((candidate) => candidate.id === option.value)?.stack }}>{option.title}</Text>}
      />
      <Reset testID={part(props.testID, "reset")} name={props.resetLabel} disabled={props.value === props.defaultValue} onPress={() => props.onChange(props.defaultValue)} />
      {custom() ? (
        <Input
          testID={part(props.testID, "custom")} value={props.custom} onChange={props.onCustomChange}
          class="basis-full" placeholder={t("settings.openchamber.visual.field.customFontPlaceholder")}
          label={t("settings.openchamber.visual.field.customFontAria")}
        />
      ) : null}
    </SettingsStackedField>
  );
}

function Choice<T extends string>(props: {
  label: string; value: T; options: readonly Option<T>[]; change: (value: T) => void; placeholder?: string; testID?: string;
  popupClass?: string;
}) {
  return (
    <Select
      testID={props.testID} label={props.label} value={props.value}
      options={selectOptions(props.options)} placeholder={props.placeholder} triggerClass={SETTINGS_SELECT_TRIGGER_CLASS}
      fitContent={Boolean(props.popupClass)} popupClass={props.popupClass}
      onValueChange={(value) => {
        const selection = props.options.find((option) => option.value === value);
        if (selection) props.change(selection.value);
      }}
    />
  );
}

export function OpenChamberVisualSettings(props: OpenChamberVisualSettingsProps) {
  const store = useUIStore.getState;
  const has = (name: VisibleSetting) => props.visibleSettings?.includes(name) ?? true;
  const storeMobile = select(useUIStore, (state) => state.isMobile);
  const mobile = () => props.isMobile ?? storeMobile();
  const enabledTheme = () => has("theme") && !props.isVSCode;
  const scrollbar = () => has("scrollbars") && !enabledTheme();
  const installName = signal("");
  const orientation = signal<Orientation>("system");
  let editRevision = 0;
  let nameEdited = false;
  let orientationRevision = 0;

  effect(() => {
    const loaded = props.pwaAppName ?? "";
    if (!nameEdited) installName.set(loaded);
  });
  effect(() => { orientation.set(props.pwaOrientation ?? "system"); });

  const persist = (patch: Partial<DesktopSettings>) => { void props.saveSettings?.(patch); };
  const changeLocale = async (next: Locale) => {
    const current = captureRuntimeInstance();
    if (await setLocale(next) && current()) persist({ locale: next });
  };

  const applyName = async (name: string) => {
    const normalized = name.trim().replace(/\s+/g, " ").slice(0, 64);
    const revision = ++editRevision;
    const current = captureRuntimeInstance();
    const fallback = props.defaultPwaAppName ?? "";
    await props.saveSettings?.({ pwaAppName: normalized });
    if (!current() || revision !== editRevision) return;
    const resolved = await props.applyInstallName?.(normalized);
    if (!current() || revision !== editRevision) return;
    nameEdited = false;
    installName.set(resolved ?? (normalized || fallback));
  };

  const applyOrientation = async (next: Orientation) => {
    orientation.set(next);
    const revision = ++orientationRevision;
    const current = captureRuntimeInstance();
    await props.saveSettings?.({ pwaOrientation: next });
    if (!current() || revision !== orientationRevision) return;
    const resolved = await props.applyOrientation?.(next);
    if (current() && revision === orientationRevision && resolved) orientation.set(resolved);
  };

  const keyboard = (next: MobileKeyboardMode) => {
    store().setMobileKeyboardMode(next);
    persist({ mobileKeyboardMode: next });
  };

  const scrollbarRow = () => (
    <SettingsCheckboxRow
      testID={part(props.testID, "scrollbars")} checked={useUIStore((state) => state.alwaysShowScrollbars === true)}
      onChange={store().setAlwaysShowScrollbars} label={t("settings.openchamber.visual.field.alwaysShowScrollbars")}
      info={t("settings.openchamber.visual.field.alwaysShowScrollbarsHint")} settingsItem="appearance.scrollbars-vscode"
    />
  );

  const settings = select(useUIStore, (state) => ({
    uiFont: state.uiFont, setUiFont: state.setUiFont,
    monoFont: state.monoFont, setMonoFont: state.setMonoFont,
    customUiFont: state.customUiFont, setCustomUiFont: state.setCustomUiFont,
    customMonoFont: state.customMonoFont, setCustomMonoFont: state.setCustomMonoFont,
    uiFontWeight: state.uiFontWeight, setUiFontWeight: state.setUiFontWeight,
    fontSize: state.fontSize, setFontSize: state.setFontSize,
    chatFontSize: state.chatFontSize, setChatFontSize: state.setChatFontSize,
    terminalFontSize: state.terminalFontSize, setTerminalFontSize: state.setTerminalFontSize,
    editorFontSize: state.editorFontSize, setEditorFontSize: state.setEditorFontSize,
    padding: state.padding, setPadding: state.setPadding,
    inputBarOffset: state.inputBarOffset, setInputBarOffset: state.setInputBarOffset,
  }), shallow);
  const density = () => {
    const interfaceFont = has("fontSize") && !mobile();
    const terminal = has("terminalFontSize");
    const editor = has("editorFontSize");
    const spacing = has("spacing");
    const offset = has("inputBarOffset") && mobile();
    const blocked = props.webFontsBlocked === true;
    if (!has("fontSize") && !terminal && !editor && !spacing && !scrollbar() && !offset) return null;
    const uiFont = () => blocked && UI_FONT_OPTION_MAP[settings().uiFont]?.source ? DEFAULT_UI_FONT : settings().uiFont;
    const monoFont = () => blocked && CODE_FONT_OPTION_MAP[settings().monoFont]?.source ? DEFAULT_MONO_FONT : settings().monoFont;
    const numberId = (name: string) => part(props.testID, `${name}-size`);
    const onUiFont = (font: FontValue) => {
      const selected = UI_FONT_OPTIONS.find(({ id }) => id === font);
      if (selected || font === CUSTOM_FONT_ID) settings().setUiFont(selected?.id ?? CUSTOM_FONT_ID);
    };
    const onMonoFont = (font: FontValue) => {
      const selected = CODE_FONT_OPTIONS.find(({ id }) => id === font);
      if (selected || font === CUSTOM_FONT_ID) settings().setMonoFont(selected?.id ?? CUSTOM_FONT_ID);
    };
    return (
      <SettingsSection title={t("settings.openchamber.visual.section.densityAndType")} contentClass={SETTINGS_FIELDS_STACK_CLASS}>
        {interfaceFont || terminal ? <SettingsTwoColumn>
          {interfaceFont ? <FontPicker
            testID={part(props.testID, "interface-font")} value={uiFont()} defaultValue={DEFAULT_UI_FONT} options={UI_FONT_OPTIONS} popupClass="min-w-[12.125rem]"
            label={t("settings.openchamber.visual.field.interfaceFont")} selectLabel={t("settings.openchamber.visual.field.selectInterfaceFontAria")}
            resetLabel={t("settings.openchamber.visual.actions.resetInterfaceFontAria")} settingsItem="appearance.interface-font-size"
            onChange={onUiFont} custom={settings().customUiFont} onCustomChange={settings().setCustomUiFont} blocked={blocked}
          /> : null}
          {terminal ? <FontPicker
            testID={part(props.testID, "code-font")} value={monoFont()} defaultValue={DEFAULT_MONO_FONT} options={CODE_FONT_OPTIONS} popupClass="min-w-44"
            label={t("settings.openchamber.visual.field.codeFont")} selectLabel={t("settings.openchamber.visual.field.selectCodeFontAria")}
            resetLabel={t("settings.openchamber.visual.actions.resetCodeFontAria")}
            onChange={onMonoFont} custom={settings().customMonoFont} onCustomChange={settings().setCustomMonoFont} blocked={blocked}
          /> : null}
        </SettingsTwoColumn> : null}
        {blocked && (interfaceFont || terminal) ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.openchamber.visual.field.webFontsEnterprise")}</Text> : null}
        {interfaceFont || terminal || editor ? <SettingsTwoColumn>
          {interfaceFont ? <>
            <NumberSetting testID={numberId("interface")} label={t("settings.openchamber.visual.field.interfaceFontSize")}
              inputLabel={t("settings.openchamber.visual.field.fontSizePercentageAria")} value={settings().fontSize} update={settings().setFontSize}
              min={50} max={200} step={5} initial={100} unit="%" mobile={mobile()} resetLabel={t("settings.openchamber.visual.actions.resetFontSizeAria")} />
            <NumberSetting testID={numberId("chat")} label={t("settings.openchamber.visual.field.chatFontSize")}
              inputLabel={t("settings.openchamber.visual.field.chatFontSizePercentageAria")} value={settings().chatFontSize} update={settings().setChatFontSize}
              min={50} max={200} step={5} initial={100} unit="%" mobile={mobile()} resetLabel={t("settings.openchamber.visual.actions.resetChatFontSizeAria")} settingsItem="appearance.chat-font-size" />
            <SettingsStackedField label={t("settings.openchamber.visual.field.interfaceFontWeight")} info={t("settings.openchamber.visual.field.interfaceFontWeightInfo")}
              settingsItem="appearance.interface-font-weight" controlClass="w-full">
              <SettingsChipGroup testID={part(props.testID, "font-weight")}
                value={settings().uiFontWeight} onChange={settings().setUiFontWeight} accessibilityLabel={t("settings.openchamber.visual.field.interfaceFontWeight")}
                options={UI_FONT_WEIGHT_OPTIONS.map((value) => ({ value, label: translate(WEIGHT_KEYS[value]) }))}
              />
            </SettingsStackedField>
          </> : null}
          {terminal ? <NumberSetting testID={numberId("terminal")} label={t("settings.openchamber.visual.field.terminalFontSize")}
            settingsItem="appearance.terminal-font-size" value={settings().terminalFontSize} update={settings().setTerminalFontSize}
            min={9} max={52} step={1} initial={14} unit="px" mobile={mobile()} resetLabel={t("settings.openchamber.visual.actions.resetTerminalFontSizeAria")} /> : null}
          {editor ? <NumberSetting testID={numberId("editor")} label={t("settings.openchamber.visual.field.editorFontSize")}
            settingsItem="appearance.editor-font-size" value={settings().editorFontSize} update={settings().setEditorFontSize}
            min={9} max={32} step={1} initial={DEFAULT_EDITOR_FONT_SIZE} unit="px" mobile={mobile()} resetLabel={t("settings.openchamber.visual.actions.resetEditorFontSizeAria")} /> : null}
        </SettingsTwoColumn> : null}
        {spacing || offset ? <SettingsTwoColumn>
          {spacing ? <NumberSetting testID={part(props.testID, "spacing")} label={t("settings.openchamber.visual.field.spacingDensity")}
            settingsItem="appearance.spacing-density" value={settings().padding} update={settings().setPadding}
            min={50} max={200} step={5} initial={100} unit="%" mobile={mobile()} resetLabel={t("settings.openchamber.visual.actions.resetSpacingAria")} /> : null}
          {offset ? <NumberSetting testID={part(props.testID, "input-offset")} label={t("settings.openchamber.visual.field.inputBarOffset")}
            info={t("settings.openchamber.visual.field.inputBarOffsetTooltip")} settingsItem="appearance.input-bar-offset"
            value={settings().inputBarOffset} update={settings().setInputBarOffset} min={0} max={100} step={5} initial={0} unit="px" mobile={mobile()}
            resetLabel={t("settings.openchamber.visual.actions.resetInputBarOffsetAria")} /> : null}
        </SettingsTwoColumn> : null}
        {scrollbar() ? scrollbarRow() : null}
      </SettingsSection>
    );
  };

  const localization = () => has("theme") || has("timeFormat") || has("weekStart") ? (
    <SettingsSection title={t("settings.openchamber.visual.section.localization")}>
      <SettingsTwoColumn>
        <SettingsStackedField label={t("settings.appearance.language.label")} info={t("settings.appearance.language.description")} settingsItem="appearance.language">
          <Select testID={part(props.testID, "language")} label={t("settings.appearance.language.select")} value={locale()}
            triggerClass={SETTINGS_SELECT_TRIGGER_CLASS} options={LOCALES.map((value) => ({ value, title: label(value) }))}
            onValueChange={(value) => {
              const next = LOCALES.find((candidate) => candidate === value);
              if (next) void changeLocale(next);
            }} />
        </SettingsStackedField>
        {has("timeFormat") || has("weekStart") ? <View class={SETTINGS_FIELDS_STACK_CLASS}>
          {has("timeFormat") ? <SettingsStackedField label={t("settings.openchamber.visual.field.timeFormat")} settingsItem="appearance.time-format">
            <Choice testID={part(props.testID, "time-format")} label={t("settings.openchamber.visual.field.selectTimeFormatAria")} popupClass="min-w-32"
              value={useUIStore((state) => state.timeFormatPreference)} options={TIME_FORMAT} change={(next) => {
                store().setTimeFormatPreference(next);
                persist({ timeFormatPreference: next });
              }} />
          </SettingsStackedField> : null}
          {has("weekStart") ? <SettingsStackedField label={t("settings.openchamber.visual.field.weekStartsOn")} settingsItem="appearance.week-start">
            <Choice testID={part(props.testID, "week-start")} label={t("settings.openchamber.visual.field.selectWeekStartAria")}
              value={useUIStore((state) => state.weekStartPreference)} options={WEEK_START} change={(next) => {
                store().setWeekStartPreference(next);
                persist({ weekStartPreference: next });
              }} />
          </SettingsStackedField> : null}
        </View> : null}
      </SettingsTwoColumn>
    </SettingsSection>
  ) : null;

  const windowControls = () => has("windowControlsPosition") && props.showWindowControlsPosition ? (
    <SettingsSection title={t("settings.openchamber.desktopNetwork.field.windowControls")} info={t("settings.openchamber.desktopNetwork.field.windowControlsPositionDescription")}>
      <SettingsTwoColumn>
        <SettingsStackedField label={t("settings.openchamber.desktopNetwork.field.windowControlsPosition")} settingsItem="sessions.desktop-window-controls-position">
          <SettingsChipGroup value={useUIStore((state) => state.desktopWindowControlsPosition)} options={chips(WINDOW_POSITION)}
            accessibilityLabel={t("settings.openchamber.desktopNetwork.field.windowControlsPositionAria")} onChange={(next: DesktopWindowControlsPosition) => {
              store().setDesktopWindowControlsPosition(next);
              persist({ desktopWindowControlsPosition: next });
            }} />
        </SettingsStackedField>
        <SettingsStackedField label={t("settings.openchamber.desktopNetwork.field.windowControlsStyle")} settingsItem="sessions.desktop-window-controls-style">
          <SettingsChipGroup value={useUIStore((state) => state.desktopWindowControlsStyle)} options={chips(WINDOW_STYLE)}
            accessibilityLabel={t("settings.openchamber.desktopNetwork.field.windowControlsStyleAria")} onChange={(next: DesktopWindowControlsStyle) => {
              store().setDesktopWindowControlsStyle(next);
              persist({ desktopWindowControlsStyle: next });
            }} />
        </SettingsStackedField>
      </SettingsTwoColumn>
    </SettingsSection>
  ) : null;

  const appInstall = () => {
    const showName = has("pwaInstallName") && props.showPwaInstallName;
    const showOrientation = has("pwaOrientation") && props.showPwaOrientation;
    const showKeyboard = has("mobileKeyboardMode") && props.showMobileKeyboardMode;
    if (!showName && !showOrientation && !showKeyboard) return null;
    return (
      <SettingsSection title={t("settings.openchamber.visual.section.appInstall")} contentClass={SETTINGS_FIELDS_STACK_CLASS}>
        {showName ? <SettingsFieldRow label={t("settings.openchamber.visual.field.installAppName")} info={t("settings.openchamber.visual.field.installAppNameHint")}
          settingsItem="appearance.pwa-install-name" alignEnd={false} controlClass={SETTINGS_CONTROL_CLUSTER_CLASS}>
          <Input testID={part(props.testID, "pwa-name")} class="min-w-0 flex-1 @xl:w-[222px] @xl:flex-none" value={installName()}
            onChange={(value) => { editRevision++; nameEdited = true; installName.set(value.slice(0, 64)); }}
            onBlur={() => { if (nameEdited) void applyName(installName()); }} onSubmit={() => void applyName(installName())}
            label={t("settings.openchamber.visual.field.pwaInstallAppNameAria")} />
          <Reset testID={part(props.testID, "pwa-name-reset")} name={t("settings.openchamber.visual.actions.resetInstallAppNameAria")} onPress={() => {
            nameEdited = true;
            installName.set(props.defaultPwaAppName ?? "");
            void applyName("");
          }} />
        </SettingsFieldRow> : null}
        {showOrientation ? <SettingsFieldRow label={t("settings.openchamber.visual.field.installOrientation")} description={t("settings.openchamber.visual.field.installOrientationHint")}
          settingsItem="appearance.pwa-orientation" alignEnd={false} controlClass={SETTINGS_CONTROL_CLUSTER_CLASS}>
          <Choice testID={part(props.testID, "pwa-orientation")} label={t("settings.openchamber.visual.field.pwaInstallOrientationAria")}
            value={orientation()} options={ORIENTATION} placeholder={t("settings.openchamber.visual.field.selectOrientationPlaceholder")}
            change={(next) => void applyOrientation(next)} />
          <Reset testID={part(props.testID, "pwa-orientation-reset")} name={t("settings.openchamber.visual.actions.resetInstallOrientationAria")}
            disabled={orientation() === "system"} onPress={() => void applyOrientation("system")} />
        </SettingsFieldRow> : null}
        {showKeyboard ? <SettingsFieldRow label={t("settings.openchamber.visual.field.mobileKeyboardMode")} info={t("settings.openchamber.visual.field.mobileKeyboardModeHint")}
          settingsItem="appearance.mobile-keyboard-mode" alignEnd={false} controlClass={SETTINGS_CONTROL_CLUSTER_CLASS}>
          <Choice testID={part(props.testID, "keyboard-mode")} label={t("settings.openchamber.visual.field.mobileKeyboardModeAria")}
            value={useUIStore((state) => state.mobileKeyboardMode)} options={KEYBOARD} placeholder={t("settings.openchamber.visual.field.selectMobileKeyboardModePlaceholder")}
            change={keyboard} />
          <Reset testID={part(props.testID, "keyboard-mode-reset")} name={t("settings.openchamber.visual.actions.resetMobileKeyboardModeAria")}
            disabled={useUIStore((state) => state.mobileKeyboardMode) === "native"} onPress={() => keyboard("native")} />
        </SettingsFieldRow> : null}
      </SettingsSection>
    );
  };

  return (
    <View testID={props.testID}>
      {enabledTheme() ? <ThemeAppearancePicker isMobile={mobile()} variantTab={props.themeVariantTab} onVariantTabChange={props.onThemeVariantTabChange} exportTheme={props.exportTheme} /> : null}
      {density()}
      {localization()}
      {has("animatedActivityIndicators") ? (
        <SettingsSection testID={part(props.testID, "session-activity")} title={t("settings.openchamber.visual.section.sessionActivity")}
          settingsItem="appearance.session-activity" contentClass={SETTINGS_OPTION_STACK_CLASS}>
          <SettingsCheckboxRow testID={part(props.testID, "activity-toggle")} checked={props.animatedActivity?.value ?? false}
            onChange={(enabled: boolean) => props.animatedActivity?.onChange(enabled)} label={t("settings.openchamber.visual.field.animatedActivityIndicators")}
            ariaLabel={t("settings.openchamber.visual.field.animatedActivityIndicatorsAria")} info={t("settings.openchamber.visual.field.animatedActivityIndicatorsInfo")}
            settingsItem="appearance.animated-activity-indicators" />
        </SettingsSection>
      ) : null}
      {windowControls()}
      {appInstall()}
    </View>
  );
}
