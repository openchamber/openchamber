export type SettingsPageLayoutState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  body: string;
  titleLeading?: boolean;
  titleAccessory?: string;
  headerEnd?: string;
  elementTitle?: boolean;
  elementDescription?: boolean;
  scrollbarTopClearance?: number;
  props: {
    title?: string | number;
    description?: string | number;
    showSaveStatus?: boolean;
    namedBySidebar?: boolean;
    fillHeight?: boolean;
  };
};

const body = "Pick how the app looks: theme, fonts and density apply to every window.";
const longText =
  "Settings that apply to every project on this machine, kept in the settings file and synchronised to the server so that another window or device sees the same values after it reconnects";

export const settingsPageLayoutStates: readonly SettingsPageLayoutState[] = [
  { id: "settings-page-layout-base", width: 360, height: 220, direction: "ltr", body, props: { title: "Appearance", description: "Theme, fonts and density." } },
  { id: "settings-page-layout-title-only", width: 360, height: 160, direction: "ltr", body, props: { title: "Appearance" } },
  { id: "settings-page-layout-title-chrome", width: 360, height: 180, direction: "ltr", body, titleLeading: true, titleAccessory: "Beta", props: { title: "Providers and models that run long enough to truncate", description: "Connect a provider." } },
  { id: "settings-page-layout-header-end", width: 520, height: 200, direction: "ltr", body, headerEnd: "Reset to defaults", props: { title: "Shortcuts", description: "Keys for every command." } },
  { id: "settings-page-layout-save-status", width: 520, height: 200, direction: "ltr", body, props: { title: "Notifications", description: "When the app tells you about a finished reply.", showSaveStatus: true } },
  { id: "settings-page-layout-save-status-header-end", width: 520, height: 200, direction: "ltr", body, headerEnd: "Reset to defaults", props: { title: "Notifications", showSaveStatus: true } },
  { id: "settings-page-layout-status-only", width: 360, height: 160, direction: "ltr", body, props: { showSaveStatus: true } },
  { id: "settings-page-layout-element-title", width: 360, height: 200, direction: "ltr", body, elementTitle: true, elementDescription: true, props: {} },
  { id: "settings-page-layout-number-title", width: 360, height: 180, direction: "ltr", body, props: { title: 42, description: 7 } },
  { id: "settings-page-layout-no-header", width: 360, height: 120, direction: "ltr", body, props: {} },
  { id: "settings-page-layout-named-by-sidebar", width: 360, height: 120, direction: "ltr", body, props: { title: "Appearance", description: "Not shown when the sidebar names the page.", namedBySidebar: true } },
  { id: "settings-page-layout-named-by-sidebar-header-end", width: 520, height: 160, direction: "ltr", body, headerEnd: "Reset to defaults", props: { title: "Appearance", namedBySidebar: true, showSaveStatus: true } },
  { id: "settings-page-layout-named-by-sidebar-status", width: 360, height: 140, direction: "ltr", body, props: { title: "Appearance", namedBySidebar: true, showSaveStatus: true } },
  { id: "settings-page-layout-long", width: 360, height: 260, direction: "ltr", body: longText, props: { title: "Machine-wide settings for every project", description: longText } },
  { id: "settings-page-layout-translated", width: 360, height: 220, direction: "ltr", body: "Оберіть, як виглядає застосунок: тема, шрифти й щільність діють у кожному вікні.", props: { title: "Зовнішній вигляд", description: "Тема, шрифти й щільність інтерфейсу." } },
  { id: "settings-page-layout-wide", width: 900, height: 220, direction: "ltr", body, headerEnd: "Reset to defaults", props: { title: "Appearance", description: "Theme, fonts and density." } },
  { id: "settings-page-layout-fill-height", width: 360, height: 220, direction: "ltr", body, props: { title: "Logs", fillHeight: true } },
  { id: "settings-page-layout-scroll-clearance", width: 360, height: 160, direction: "ltr", body: longText, scrollbarTopClearance: 40, props: { title: "Appearance" } },
  { id: "settings-page-layout-narrow", width: 200, height: 260, direction: "ltr", body, headerEnd: "Reset", props: { title: "Appearance", description: "Theme, fonts and density." } },
  { id: "settings-page-layout-rtl", width: 360, height: 220, direction: "rtl", body: "اختر مظهر التطبيق: السمة والخطوط والكثافة.", headerEnd: "إعادة التعيين", props: { title: "المظهر", description: "السمة والخطوط والكثافة." } },
];

export const settingsPageLayoutMobileStates: readonly SettingsPageLayoutState[] = [
  { id: "settings-page-layout-mobile-title", width: 360, height: 140, direction: "ltr", body, props: { title: "Appearance" } },
  { id: "settings-page-layout-mobile-description", width: 360, height: 180, direction: "ltr", body, props: { title: "Appearance", description: "Theme, fonts and density." } },
  { id: "settings-page-layout-mobile-title-chrome", width: 360, height: 180, direction: "ltr", body, titleLeading: true, titleAccessory: "Beta", props: { title: "Providers" } },
  { id: "settings-page-layout-mobile-header-end", width: 360, height: 180, direction: "ltr", body, headerEnd: "Reset", props: { title: "Shortcuts" } },
];
