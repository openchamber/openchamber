import type { JSX } from "nsh";
import type { ShortcutActionId } from "@/lib/shortcuts";

import { Icon } from "./icon";
import type { IconName } from "./icon";

export type CommandEntry = {
  id: string;
  title: string;
  icon: JSX.Element;
  shortcutId?: ShortcutActionId;
  searchText: string;
  detail?: string;
  keywords?: string;
  secondary?: boolean;
  onSelect: () => void;
};

type Action = () => void | boolean | Promise<void>;
type Run = (fn: Action) => () => void;
type TitleKey = `commandPalette.item.${"newSession" | "quickWorktree" | "newWorktreeDialog" | "newLead"}`;

const noop = () => {};

type CreateCommandsOptions = {
  t: (key: TitleKey) => string;
  run: Run;
  startSession: () => void;
  isVSCodeRuntime?: boolean;
  createWorktreeSession?: () => Promise<string | null>;
  openNewWorktreeDialog?: () => void | boolean;
  openOrToggleLeadDraft?: () => void;
};

export function createCommands({
  t,
  run,
  startSession,
  isVSCodeRuntime = false,
  createWorktreeSession,
  openNewWorktreeDialog = noop,
  openOrToggleLeadDraft = noop,
}: CreateCommandsOptions): CommandEntry[] {
  const entry = (id: string, key: TitleKey, icon: IconName, shortcutId: ShortcutActionId, action: Action): CommandEntry => {
    const title = t(key);
    return {
      id,
      title,
      icon: <Icon name={icon} class="me-2 h-4 w-4" />,
      shortcutId,
      searchText: title,
      onSelect: run(action),
    };
  };

  const entries = [
    entry("new-session", "commandPalette.item.newSession", "add", "new_chat", startSession),
    entry("new-worktree", "commandPalette.item.quickWorktree", "flashlight", "new_chat_worktree", () => {
      void createWorktreeSession?.();
    }),
    entry("new-worktree-dialog", "commandPalette.item.newWorktreeDialog", "worktree", "open_new_worktree_dialog", openNewWorktreeDialog),
  ];
  if (!isVSCodeRuntime) {
    entries.push(entry("new-lead", "commandPalette.item.newLead", "lead", "new_lead", () => openOrToggleLeadDraft()));
  }
  return entries;
}
