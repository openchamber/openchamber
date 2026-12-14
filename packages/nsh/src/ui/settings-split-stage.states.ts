export type SettingsSplitStageState = {
  id: string;
  width: number;
  height?: number;
  direction?: "rtl";
  props: {
    showSidebar: boolean;
    sidebar: "item" | "text" | "translated" | "error";
    content: "text" | "long" | "error" | false | null;
  };
};

export const settingsSplitStageRows: readonly (readonly SettingsSplitStageState[])[] = [
  [
    { id: "settings-split-stage-sidebar", width: 250, props: { showSidebar: true, sidebar: "item", content: null } },
    { id: "settings-split-stage-detail", width: 250, props: { showSidebar: false, sidebar: "text", content: "text" } },
    { id: "settings-split-stage-both", width: 250, props: { showSidebar: true, sidebar: "text", content: "text" } },
    { id: "settings-split-stage-empty", width: 250, props: { showSidebar: false, sidebar: "text", content: null } },
  ],
  [
    { id: "settings-split-stage-narrow", width: 144, props: { showSidebar: false, sidebar: "text", content: "long" } },
    { id: "settings-split-stage-rtl", width: 400, direction: "rtl", props: { showSidebar: true, sidebar: "translated", content: null } },
    { id: "settings-split-stage-empty-detail", width: 250, props: { showSidebar: true, sidebar: "text", content: false } },
  ],
  [
    { id: "settings-split-stage-sidebar-error", width: 440, height: 544, props: { showSidebar: true, sidebar: "error", content: null } },
    { id: "settings-split-stage-detail-error", width: 440, height: 544, props: { showSidebar: false, sidebar: "text", content: "error" } },
  ],
];

export const settingsSplitStageStates = settingsSplitStageRows.flat();
export const settingsSplitStageTranslatedText = "يستخدم الوكيل هذا الوصف ليقرر متى يحمّل المهارة";
export const settingsSplitStageError = "Settings pane failed";
