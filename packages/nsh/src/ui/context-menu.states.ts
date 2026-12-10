import type { IconName } from "./icons";

export type ContextMenuFixtureItem = {
  id: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  destructive?: boolean;
};

export const contextMenuTrigger = "Right-click a session";

export const contextMenuItems: ContextMenuFixtureItem[] = [
  { id: "rename", label: "Rename", icon: "edit-box" },
  { id: "archive", label: "Archive", icon: "archive" },
  { id: "move", label: "Move to folder", disabled: true },
];

export const contextMenuSubmenu = { id: "share", label: "Share", items: [{ id: "copy-link", label: "Copy link" }] };

export const contextMenuDanger: ContextMenuFixtureItem = { id: "delete", label: "Delete", icon: "delete-bin", destructive: true };
