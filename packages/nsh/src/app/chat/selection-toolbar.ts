import { keymap } from "nsh";

import { shortcutRegistry } from "@/lib/shortcuts/registry";

type SelectionToolbar = { addToChat: () => void; dismiss: () => void };

const toolbars: SelectionToolbar[] = [];
let stopBindings: (() => void) | null = null;

/**
 * React's active selection toolbar (`lib/addSelectionToChat`), which reads the DOM and CodeMirror
 * NSH has none of: while a text selection's menu shows, the Add to chat shortcut adds the newest
 * menu's selection to the composer and Escape dismisses it. React's shortcut finds nothing to add
 * without a menu (no DOM selection here), so the shortcut is registered only while one shows.
 */
export function registerActiveSelectionToolbar(toolbar: SelectionToolbar): () => void {
  toolbars.push(toolbar);
  bind();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    release(toolbar);
  };
}

/** The newest toolbar's Add to chat; false when no menu shows. */
export function invokeActiveSelectionAddToChat(): boolean {
  const toolbar = toolbars.at(-1);
  if (!toolbar) return false;
  release(toolbar);
  toolbar.addToChat();
  return true;
}

function dismissActiveSelectionToolbar(): void {
  const toolbar = toolbars.at(-1);
  if (!toolbar) return;
  release(toolbar);
  toolbar.dismiss();
}

function release(toolbar: SelectionToolbar): void {
  const at = toolbars.indexOf(toolbar);
  if (at < 0) return;
  toolbars.splice(at, 1);
  if (toolbars.length === 0) {
    stopBindings?.();
    stopBindings = null;
  }
}

function bind(): void {
  if (stopBindings) return;
  const stopShortcut = shortcutRegistry.register("add_selection_to_chat", () => (invokeActiveSelectionAddToChat() ? undefined : false));
  const stopEscape = keymap.bind("escape", dismissActiveSelectionToolbar, { when: "always" });
  stopBindings = () => {
    stopShortcut();
    stopEscape();
  };
}
