export type IpadSidebarResizeHandleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    side: "left" | "right";
    isResizing: boolean;
  };
  labelKey: "sidebar.resize.leftPanelAria" | "sidebar.resize.rightPanelAria";
  projectName?: string;
};

export const IPAD_RESIZE_FRAME_HEIGHT = 64;

export const ipadSidebarResizeHandleStates: readonly IpadSidebarResizeHandleState[] = [
  { id: "ipad-sidebar-resize-handle-base", width: 320, direction: "ltr", props: { side: "left", isResizing: false }, labelKey: "sidebar.resize.leftPanelAria" },
  { id: "ipad-sidebar-resize-handle-right", width: 320, direction: "ltr", props: { side: "right", isResizing: false }, labelKey: "sidebar.resize.rightPanelAria" },
  { id: "ipad-sidebar-resize-handle-left-active", width: 320, direction: "ltr", props: { side: "left", isResizing: true }, labelKey: "sidebar.resize.leftPanelAria" },
  { id: "ipad-sidebar-resize-handle-right-active", width: 320, direction: "ltr", props: { side: "right", isResizing: true }, labelKey: "sidebar.resize.rightPanelAria" },
  { id: "ipad-sidebar-resize-handle-narrow-long-label", width: 160, direction: "ltr", props: { side: "right", isResizing: false }, labelKey: "sidebar.resize.rightPanelAria", projectName: "OpenChamber Native Shell compatibility and accessibility review" },
  { id: "ipad-sidebar-resize-handle-left-rtl", width: 320, direction: "rtl", props: { side: "left", isResizing: false }, labelKey: "sidebar.resize.leftPanelAria" },
  { id: "ipad-sidebar-resize-handle-right-rtl", width: 320, direction: "rtl", props: { side: "right", isResizing: false }, labelKey: "sidebar.resize.rightPanelAria" },
  { id: "ipad-sidebar-resize-handle-left-active-rtl", width: 320, direction: "rtl", props: { side: "left", isResizing: true }, labelKey: "sidebar.resize.leftPanelAria" },
  { id: "ipad-sidebar-resize-handle-right-active-rtl", width: 320, direction: "rtl", props: { side: "right", isResizing: true }, labelKey: "sidebar.resize.rightPanelAria" },
];

export function resizeHandleLabel(label: string, projectName?: string) {
  return projectName ? `${label}: ${projectName}` : label;
}
