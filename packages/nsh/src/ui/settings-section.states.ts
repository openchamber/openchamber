import type { SettingsSearchAvailabilityContext } from "@/lib/settings/search";

export type Direction = "ltr" | "rtl";

export type Availability = "web" | "vscode" | "none";

export const SETTINGS_WEB_CONTEXT: SettingsSearchAvailabilityContext = {
  isVSCode: false,
  isWeb: true,
  isDesktop: false,
  isMobile: false,
  isDesktopLocalOrigin: false,
  isMac: false,
  isWindows: false,
  isLinux: false,
  routingAvailable: false,
  enterpriseMode: false,
  jevBlockedByEnterprise: false,
  accountsAvailable: false,
};

export const SETTINGS_VSCODE_CONTEXT: SettingsSearchAvailabilityContext = { ...SETTINGS_WEB_CONTEXT, isVSCode: true, isWeb: false };

export const SETTINGS_NEW_ANCHORS: readonly string[] = ["notifications.pullRequests", "appearance.color-mode"];

export const SETTINGS_VSCODE_UNAVAILABLE_ANCHORS: readonly string[] = ["notifications.pullRequests"];

export const SETTINGS_FIXTURE_ANCHORS: readonly string[] = [
  "notifications.pullRequests",
  "notifications.events",
  "appearance.color-mode",
  "appearance.language",
  "appearance.file-editor-keymap",
];

type Frame = { id: string; width: number; direction: Direction; availability: Availability };

const LONG = "Show a notification when a pull request you follow is reviewed, merged or closed by someone else";

export type SettingsBadgeState = Frame & { props: { children: string } };

export const settingsBadgeStates: readonly SettingsBadgeState[] = [
  { id: "settings-section-badge", width: 320, direction: "ltr", availability: "none", props: { children: "Beta" } },
  { id: "settings-section-badge-rtl", width: 320, direction: "rtl", availability: "none", props: { children: "تجريبي" } },
];

export type SettingsNewBadgeState = Frame & { props: { items: readonly (string | undefined)[] } };

export const settingsNewBadgeStates: readonly SettingsNewBadgeState[] = [
  { id: "settings-section-new-badge-web", width: 320, direction: "ltr", availability: "web", props: { items: ["notifications.events", "notifications.pullRequests"] } },
  { id: "settings-section-new-badge-vscode", width: 320, direction: "ltr", availability: "vscode", props: { items: ["notifications.events", "notifications.pullRequests"] } },
  { id: "settings-section-new-badge-outside", width: 320, direction: "ltr", availability: "none", props: { items: ["notifications.events", "notifications.pullRequests"] } },
  { id: "settings-section-new-badge-known", width: 320, direction: "ltr", availability: "web", props: { items: ["appearance.language", undefined] } },
  { id: "settings-section-new-badge-rtl", width: 320, direction: "rtl", availability: "web", props: { items: ["appearance.color-mode"] } },
];

export type SettingsAnchorGateState = Frame & { props: { id: string; children: string } };

export const settingsAnchorGateStates: readonly SettingsAnchorGateState[] = [
  { id: "settings-section-gate-available", width: 320, direction: "ltr", availability: "web", props: { id: "notifications.pullRequests", children: "Pull request notifications" } },
  { id: "settings-section-gate-unavailable", width: 320, direction: "ltr", availability: "vscode", props: { id: "notifications.pullRequests", children: "Pull request notifications" } },
  { id: "settings-section-gate-outside", width: 320, direction: "ltr", availability: "none", props: { id: "notifications.pullRequests", children: "Pull request notifications" } },
];

export type SettingsSectionState = Frame & {
  props: {
    title?: string;
    description?: string;
    titleAccessory?: string;
    info?: string;
    headerAction?: string;
    children: string;
    divider?: boolean;
    settingsItem?: string;
  };
};

export const settingsSectionStates: readonly SettingsSectionState[] = [
  {
    id: "settings-section-section-full",
    width: 640,
    direction: "ltr",
    availability: "web",
    props: {
      title: "Color mode",
      description: "Follow the system or keep one appearance.",
      titleAccessory: "Beta",
      info: "Applies to every window.",
      headerAction: "Reset",
      children: "Section content",
      settingsItem: "appearance.color-mode",
    },
  },
  { id: "settings-section-section-title", width: 640, direction: "ltr", availability: "web", props: { title: "Language", children: "Section content", settingsItem: "appearance.language" } },
  { id: "settings-section-section-divider", width: 640, direction: "ltr", availability: "none", props: { title: "Language", divider: true, children: "Section content" } },
  { id: "settings-section-section-description", width: 640, direction: "ltr", availability: "none", props: { description: "Only a description above the content.", children: "Section content" } },
  { id: "settings-section-section-bare", width: 640, direction: "ltr", availability: "none", props: { children: "Section content" } },
  { id: "settings-section-section-action", width: 640, direction: "ltr", availability: "none", props: { headerAction: "Reset", children: "Section content" } },
  { id: "settings-section-section-long", width: 320, direction: "ltr", availability: "web", props: { title: LONG, description: LONG, headerAction: "Reset", children: "Section content", settingsItem: "notifications.pullRequests" } },
  { id: "settings-section-section-narrow", width: 160, direction: "ltr", availability: "none", props: { title: "Color mode", description: "Follow the system.", children: "Section content" } },
  { id: "settings-section-section-uk", width: 640, direction: "ltr", availability: "none", props: { title: "Режим кольорів", description: "Дотримуватися системи або тримати один вигляд.", children: "Вміст розділу" } },
  { id: "settings-section-section-rtl", width: 640, direction: "rtl", availability: "web", props: { title: "وضع الألوان", description: "اتبع النظام أو احتفظ بمظهر واحد.", headerAction: "إعادة", children: "محتوى القسم", settingsItem: "appearance.color-mode" } },
];

export type SettingsTwoColumnState = Frame & { props: { children: readonly string[] } };

export const settingsTwoColumnStates: readonly SettingsTwoColumnState[] = [
  { id: "settings-section-two-column-narrow", width: 320, direction: "ltr", availability: "none", props: { children: ["First column", "Second column"] } },
  { id: "settings-section-two-column-wide", width: 800, direction: "ltr", availability: "none", props: { children: ["First column", "Second column", "Third column"] } },
  { id: "settings-section-two-column-rtl", width: 800, direction: "rtl", availability: "none", props: { children: ["العمود الأول", "العمود الثاني"] } },
];

export type SettingsGroupTitleState = Frame & { props: { children: string; as?: "h2" | "h3" | "div" } };

export const settingsGroupTitleStates: readonly SettingsGroupTitleState[] = [
  { id: "settings-section-group-title", width: 320, direction: "ltr", availability: "none", props: { children: "Behavior" } },
  { id: "settings-section-group-title-h2", width: 320, direction: "ltr", availability: "none", props: { children: "Behavior", as: "h2" } },
  { id: "settings-section-group-title-div", width: 320, direction: "ltr", availability: "none", props: { children: "Behavior", as: "div" } },
  { id: "settings-section-group-title-long", width: 160, direction: "ltr", availability: "none", props: { children: LONG } },
];

export type SettingsControlGroupState = Frame & {
  props: { title?: string; description?: string; info?: string; children: string; settingsItem?: string };
};

export const settingsControlGroupStates: readonly SettingsControlGroupState[] = [
  {
    id: "settings-section-control-group-full",
    width: 320,
    direction: "ltr",
    availability: "web",
    props: { title: "Pull requests", description: "Reviews, merges and closes.", info: "Sent to this device only.", children: "Group content", settingsItem: "notifications.pullRequests" },
  },
  { id: "settings-section-control-group-description", width: 320, direction: "ltr", availability: "none", props: { description: "Reviews, merges and closes.", children: "Group content" } },
  { id: "settings-section-control-group-bare", width: 320, direction: "ltr", availability: "none", props: { children: "Group content" } },
  { id: "settings-section-control-group-rtl", width: 320, direction: "rtl", availability: "web", props: { title: "طلبات الدمج", description: "المراجعات والدمج والإغلاق.", children: "محتوى المجموعة", settingsItem: "notifications.pullRequests" } },
];

export type SettingsStackedFieldState = Frame & {
  props: { label: string; description?: string; info?: string; descriptionPlacement?: "before" | "after"; children: string; settingsItem?: string };
};

export const settingsStackedFieldStates: readonly SettingsStackedFieldState[] = [
  { id: "settings-section-stacked-before", width: 320, direction: "ltr", availability: "none", props: { label: "Font size", description: "Used in the chat.", children: "Control" } },
  { id: "settings-section-stacked-after", width: 320, direction: "ltr", availability: "none", props: { label: "Font size", description: "Used in the chat.", descriptionPlacement: "after", children: "Control" } },
  { id: "settings-section-stacked-new", width: 320, direction: "ltr", availability: "web", props: { label: "Color mode", info: "Applies to every window.", children: "Control", settingsItem: "appearance.color-mode" } },
  { id: "settings-section-stacked-plain", width: 320, direction: "ltr", availability: "web", props: { label: "Language", children: "Control", settingsItem: "appearance.language" } },
  { id: "settings-section-stacked-long", width: 160, direction: "ltr", availability: "none", props: { label: LONG, description: LONG, children: "Control" } },
  { id: "settings-section-stacked-rtl", width: 320, direction: "rtl", availability: "none", props: { label: "حجم الخط", description: "يستخدم في المحادثة.", children: "عنصر" } },
];

export type SettingsFieldRowState = Frame & {
  props: { label: string; description?: string; info?: string; children: string; settingsItem?: string; labelAccessory?: string; alignEnd?: boolean };
};

export const settingsFieldRowStates: readonly SettingsFieldRowState[] = [
  { id: "settings-section-field-row-wide", width: 640, direction: "ltr", availability: "none", props: { label: "Editor keymap", description: "Keys in the file editor.", children: "Control" } },
  { id: "settings-section-field-row-narrow", width: 320, direction: "ltr", availability: "none", props: { label: "Editor keymap", description: "Keys in the file editor.", children: "Control" } },
  { id: "settings-section-field-row-start", width: 640, direction: "ltr", availability: "none", props: { label: "Editor keymap", children: "Control", alignEnd: false } },
  { id: "settings-section-field-row-known", width: 640, direction: "ltr", availability: "web", props: { label: "Editor keymap", children: "Control", settingsItem: "appearance.file-editor-keymap", labelAccessory: "Beta", info: "Vim and Emacs bindings." } },
  { id: "settings-section-field-row-new", width: 640, direction: "ltr", availability: "web", props: { label: "Color mode", children: "Control", settingsItem: "appearance.color-mode" } },
  { id: "settings-section-field-row-long", width: 640, direction: "ltr", availability: "none", props: { label: LONG, description: LONG, children: "Control" } },
  { id: "settings-section-field-row-uk", width: 640, direction: "ltr", availability: "none", props: { label: "Розкладка редактора", description: "Клавіші в редакторі файлів.", children: "Елемент" } },
  { id: "settings-section-field-row-rtl", width: 640, direction: "rtl", availability: "none", props: { label: "اختصارات المحرر", description: "المفاتيح في محرر الملفات.", children: "عنصر" } },
];

export type SettingsInsetState = Frame & { props: { children: string; settingsItem?: string } };

export const settingsInsetStates: readonly SettingsInsetState[] = [
  { id: "settings-section-inset", width: 320, direction: "ltr", availability: "none", props: { children: "Inset content", settingsItem: "appearance.language" } },
];

export type SettingsCheckboxRowState = Frame & {
  props: {
    checked: boolean;
    label: string;
    description?: string;
    disabled?: boolean;
    ariaLabel?: string;
    settingsItem?: string;
    labelAccessory?: string;
    info?: string;
    footer?: string;
  };
};

export const settingsCheckboxRowStates: readonly SettingsCheckboxRowState[] = [
  { id: "settings-section-checkbox-off", width: 320, direction: "ltr", availability: "none", props: { checked: false, label: "Show reasoning", ariaLabel: "Show reasoning" } },
  { id: "settings-section-checkbox-on", width: 320, direction: "ltr", availability: "none", props: { checked: true, label: "Show reasoning", ariaLabel: "Show reasoning" } },
  { id: "settings-section-checkbox-description", width: 320, direction: "ltr", availability: "none", props: { checked: true, label: "Show reasoning", description: "The model's thinking, folded by default.", ariaLabel: "Show reasoning" } },
  { id: "settings-section-checkbox-disabled", width: 320, direction: "ltr", availability: "none", props: { checked: false, label: "Show reasoning", disabled: true, ariaLabel: "Show reasoning" } },
  { id: "settings-section-checkbox-disabled-on", width: 320, direction: "ltr", availability: "none", props: { checked: true, label: "Show reasoning", disabled: true, ariaLabel: "Show reasoning" } },
  { id: "settings-section-checkbox-new", width: 320, direction: "ltr", availability: "web", props: { checked: false, label: "Pull requests", settingsItem: "notifications.pullRequests", labelAccessory: "Beta", info: "Sent to this device only.", ariaLabel: "Pull requests" } },
  { id: "settings-section-checkbox-known", width: 320, direction: "ltr", availability: "web", props: { checked: false, label: "Language", settingsItem: "appearance.language", ariaLabel: "Language" } },
  { id: "settings-section-checkbox-footer", width: 320, direction: "ltr", availability: "none", props: { checked: true, label: "Play a sound", footer: "Footer content", ariaLabel: "Play a sound" } },
  { id: "settings-section-checkbox-long", width: 160, direction: "ltr", availability: "none", props: { checked: false, label: LONG, description: LONG, ariaLabel: "Long" } },
  { id: "settings-section-checkbox-uk", width: 320, direction: "ltr", availability: "none", props: { checked: true, label: "Показувати міркування", description: "Думки моделі, згорнуті за замовчуванням.", ariaLabel: "Показувати міркування" } },
  { id: "settings-section-checkbox-rtl", width: 320, direction: "rtl", availability: "none", props: { checked: true, label: "إظهار التفكير", description: "تفكير النموذج، مطوي افتراضيًا.", ariaLabel: "إظهار التفكير" } },
];

export type SettingsRadioOptionState = Frame & {
  props: { selected: boolean; label: string; description?: string; ariaLabel?: string; disabled?: boolean };
};

export const settingsRadioOptionStates: readonly SettingsRadioOptionState[] = [
  { id: "settings-section-radio-selected", width: 320, direction: "ltr", availability: "none", props: { selected: true, label: "System", ariaLabel: "System" } },
  { id: "settings-section-radio-unselected", width: 320, direction: "ltr", availability: "none", props: { selected: false, label: "Light", ariaLabel: "Light" } },
  { id: "settings-section-radio-description", width: 320, direction: "ltr", availability: "none", props: { selected: false, label: "Dark", description: "Easier on the eyes at night.", ariaLabel: "Dark" } },
  { id: "settings-section-radio-disabled", width: 320, direction: "ltr", availability: "none", props: { selected: false, label: "High contrast", disabled: true, ariaLabel: "High contrast" } },
  { id: "settings-section-radio-long", width: 160, direction: "ltr", availability: "none", props: { selected: false, label: LONG, description: LONG, ariaLabel: "Long" } },
  { id: "settings-section-radio-rtl", width: 320, direction: "rtl", availability: "none", props: { selected: true, label: "النظام", description: "اتبع إعدادات الجهاز.", ariaLabel: "النظام" } },
];

export type SettingsRadioGroupState = Frame & {
  props: { "aria-label": string; value: string; options: readonly { value: string; label: string }[] };
};

export const settingsRadioGroupStates: readonly SettingsRadioGroupState[] = [
  {
    id: "settings-section-radio-group",
    width: 320,
    direction: "ltr",
    availability: "none",
    props: { "aria-label": "Color mode", value: "system", options: [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }] },
  },
];

export type SettingsChipOptionState = { value: string; label: string; disabled?: boolean; tooltip?: string };

export type SettingsChipGroupState = Frame & {
  props: { value: string; "aria-label"?: string; options: readonly SettingsChipOptionState[] };
};

export const settingsChipGroupStates: readonly SettingsChipGroupState[] = [
  {
    id: "settings-section-chips",
    width: 320,
    direction: "ltr",
    availability: "none",
    props: { value: "auto", "aria-label": "Density", options: [{ value: "compact", label: "Compact" }, { value: "auto", label: "Auto" }, { value: "roomy", label: "Roomy" }] },
  },
  {
    id: "settings-section-chips-tooltips",
    width: 320,
    direction: "ltr",
    availability: "none",
    props: {
      value: "web",
      "aria-label": "Runtime",
      options: [
        { value: "web", label: "Web", tooltip: "Runs in the browser." },
        { value: "desktop", label: "Desktop", disabled: true, tooltip: "Needs the desktop app." },
        { value: "mobile", label: "Mobile", disabled: true },
      ],
    },
  },
  {
    id: "settings-section-chips-narrow",
    width: 160,
    direction: "ltr",
    availability: "none",
    props: { value: "compact", "aria-label": "Density", options: [{ value: "compact", label: "Compact" }, { value: "auto", label: "Auto" }, { value: "roomy", label: "Roomy" }] },
  },
  {
    id: "settings-section-chips-rtl",
    width: 320,
    direction: "rtl",
    availability: "none",
    props: { value: "auto", "aria-label": "الكثافة", options: [{ value: "compact", label: "مضغوط" }, { value: "auto", label: "تلقائي" }, { value: "roomy", label: "واسع" }] },
  },
];
