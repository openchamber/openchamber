type SettingsSidebarLayoutState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: {
    variant?: "sidebar" | "background";
    isVSCode?: boolean;
    className?: string;
  };
  rowCount: number;
  label?: string;
  initialRow?: number;
  slots?: "controls" | "disabled";
};

const prefix = "settings-sidebar-layout";
const scrollState = {
  width: 240, height: 184, direction: "ltr", props: {}, rowCount: 8, slots: "controls",
} as const;

export const middleRow = 2;
export const lastRow = scrollState.rowCount - 1;

export const settingsSidebarLayoutStates: readonly SettingsSidebarLayoutState[] = [
  { id: `${prefix}-base`, width: 232, height: 120, direction: "ltr", props: {}, rowCount: 2 },
  { id: `${prefix}-background`, width: 232, height: 120, direction: "ltr", props: { variant: "background" }, rowCount: 2 },
  { id: `${prefix}-empty`, width: 180, height: 120, direction: "ltr", props: { className: "rounded-lg" }, rowCount: 0, slots: "disabled" },
  { id: `${prefix}-narrow-rtl`, width: 156, height: 120, direction: "rtl", props: {}, rowCount: 1, label: "إعدادات اختصارات لوحة المفاتيح للمشاريع ومساحات العمل" },
  { id: `${prefix}-vscode`, width: 200, height: 120, direction: "ltr", props: { isVSCode: true }, rowCount: 2 },
  { ...scrollState, id: `${prefix}-scroll-top` },
  { ...scrollState, id: `${prefix}-scroll-middle`, initialRow: middleRow },
  { ...scrollState, id: `${prefix}-scroll-end`, initialRow: lastRow, props: { variant: "background" } },
];
