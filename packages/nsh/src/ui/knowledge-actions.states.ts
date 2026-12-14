export type KnowledgeActionsItem = {
  id: string;
  label: string;
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
};

export type KnowledgeActionsState =
  | { kind: "pin"; id: string; width: number; direction: "ltr" | "rtl"; pinned: boolean; alwaysVisible?: boolean }
  | { kind: "menu"; id: string; width: number; direction: "ltr" | "rtl"; disabled?: boolean; alwaysVisible?: boolean }
  | { kind: "context"; id: string; width: number; direction: "ltr" | "rtl"; disabled?: boolean; row: string };

export const knowledgeActionsItems: readonly KnowledgeActionsItem[] = [
  { id: "open", label: "Open" },
  { id: "rename", label: "Rename", hint: "Give this note a new title" },
  { id: "move", label: "Move to the project shared with every machine of this account" },
  { id: "archive", label: "Archive", disabled: true },
  { id: "delete", label: "Delete", destructive: true },
];

export const knowledgeActionsStates: readonly KnowledgeActionsState[] = [
  { kind: "pin", id: "knowledge-actions-pin", width: 320, direction: "ltr", pinned: false, alwaysVisible: true },
  { kind: "pin", id: "knowledge-actions-pin-pinned", width: 320, direction: "ltr", pinned: true, alwaysVisible: true },
  { kind: "pin", id: "knowledge-actions-pin-reveal", width: 320, direction: "ltr", pinned: false },
  { kind: "menu", id: "knowledge-actions-menu", width: 320, direction: "ltr", alwaysVisible: true },
  { kind: "menu", id: "knowledge-actions-menu-disabled", width: 320, direction: "ltr", disabled: true, alwaysVisible: true },
  { kind: "menu", id: "knowledge-actions-menu-desktop", width: 320, direction: "ltr" },
  { kind: "context", id: "knowledge-actions-context", width: 320, direction: "ltr", row: "Release checklist for the desktop build" },
  { kind: "context", id: "knowledge-actions-context-disabled", width: 320, direction: "ltr", disabled: true, row: "Archived plan" },
  { kind: "menu", id: "knowledge-actions-narrow", width: 120, direction: "ltr", alwaysVisible: true },
  { kind: "menu", id: "knowledge-actions-rtl", width: 320, direction: "rtl", alwaysVisible: true },
  { kind: "pin", id: "knowledge-actions-pin-rtl", width: 320, direction: "rtl", pinned: true, alwaysVisible: true },
];
