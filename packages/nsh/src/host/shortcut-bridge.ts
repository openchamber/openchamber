// packages/ui registers application commands in `shortcutRegistry` (`useKeybind`), and a
// dispatcher on `window` keydown turns keys into those calls. NSH sends no keydown to
// `window`, so this bridge binds each registered action's effective combo with NSH's
// keymap and calls the handlers in registration order, as the dispatcher does: the first
// that does not return false handles the key. A two-chord combo (`mod+k p`) arms its
// leader for 3 s, then binds the second chords; Escape or the timeout drops it.
//
// A text field keeps the keys it types and edits with (keymap's default `when`), so those
// never reach the bridge there; app chords bind with `when: "always"` (firesInTextField).
// For the rest, NSH consumes a bound key before it knows
// whether a handler accepted it, while React's dispatcher leaves a declined key to the
// field. So while a text field has the focus the bridge's bindings pass the key on
// (`passThrough`): a declined key reaches the field, and an accepted one also reaches it,
// where a field does nothing with a combo it does not bind. Outside fields keys are consumed,
// and so is the second chord of an armed sequence, which is often a bare letter.
import { cleanup, effect, keymap } from "nsh";

import { capturedShortcutKeys, focusedField, shortcutCaptureFocused } from "./focus";
import { dialogOpen } from "../ui/dialog/open-dialogs";
import { closeShownHint, closeTopLayer } from "../ui/tooltip-escape";

import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { useUIStore } from "@/stores/useUIStore";

const SEQUENCE_TIMEOUT_MS = 3000;

const KEY_TOKENS: Record<string, string> = {
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  comma: ",",
  period: ".",
  super: "cmd",
};

/** packages/ui's chord spelling in NSH's keystroke spelling. */
export const toNshChord = (chord: string): string => chord.split("+").map((token) => KEY_TOKENS[token] ?? token).join("+");

// React's dispatcher hears every keydown on `window`, in text fields too; NSH's keymap by
// default keeps every keystroke a field could use (arrows, Backspace and Alt-typed characters
// with any modifiers) for the field. A chord with mod, cmd or ctrl reaches the handlers in a
// field as it does in React, unless the field edits with it: caret moves and deletes by word or
// line (one app modifier on an arrow, Backspace, Delete, Home or End; Control+Return's newline
// and the like on Return, Tab and Space) and the clipboard,
// select-all and undo commands. Such a chord binds with `when: "always"` and is consumed: NSH
// takes a key before it knows whether the handler accepts it, and an accepted chord must not
// also reach the field (React prevents its default). A chord whose only app modifier is Alt
// stays with the field: on a Mac it types a character (Option+W is ∑), and consuming it for a
// handler that may decline (closing a tab with tabs off) would lose that character.
const FIELD_EDIT_KEYS = new Set(["up", "down", "left", "right", "backspace", "delete", "home", "end", "enter", "tab", "space"]);
const FIELD_EDIT_COMMANDS = new Set(["a", "c", "v", "x", "y", "z"]);
export function firesInTextField(keystroke: string): boolean {
  const parts = keystroke.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const command = ["mod", "cmd", "ctrl"].filter((modifier) => mods.has(modifier));
  if (command.length === 0) return false;
  const app = command.length + (mods.has("alt") ? 1 : 0);
  if (FIELD_EDIT_KEYS.has(key)) return app > 1;
  if (FIELD_EDIT_COMMANDS.has(key) && app === 1) return false;
  return true;
}

const ANSWERS_A_CARD: ReadonlySet<ShortcutActionId> = new Set<ShortcutActionId>(["permission_allow_once", "permission_allow_always", "permission_deny"]);

// The handler's event: no DOM target in NSH, and nothing to prevent.
const shortcutEvent = (keystroke: string) => ({
  key: keystroke.split("+").pop() ?? "",
  repeat: false,
  isComposing: false,
  target: null,
  defaultPrevented: false,
  preventDefault() {},
  stopPropagation() {},
});

function invoke(actionId: ShortcutActionId, keystroke: string): boolean {
  for (const handler of shortcutRegistry.getAll(actionId)) {
    // SAFETY: handlers read key, modifiers state and preventDefault from a keydown; this
    // carries those without a DOM target, which NSH has none of.
    if (handler(shortcutEvent(keystroke) as unknown as KeyboardEvent) !== false) return true;
  }
  return false;
}

export function invokeShortcutAction(actionId: ShortcutActionId): boolean {
  return invoke(actionId, "");
}

// One keystroke NSH refuses (reserved or invalid) would drop all: bind them one by one. A
// refused one has no key here, as an unassigned shortcut has none.
function bindAccepted(bindings: Record<string, () => void>, options: { when?: "always"; passThrough?: boolean }): () => void {
  try {
    return keymap.bind(bindings, options);
  } catch {
    const stops: (() => void)[] = [];
    for (const [keystroke, handler] of Object.entries(bindings)) {
      try {
        stops.push(keymap.bind(keystroke, handler, options));
      } catch {
        continue;
      }
    }
    return () => stops.forEach((stop) => stop());
  }
}

let installed: (() => void) | null = null;

const shortcutFocus = () => {
  const captured = capturedShortcutKeys();
  const keys = captured === undefined ? "" : captured === null ? "all" : [...captured].sort().join(",");
  return `${shortcutCaptureFocused() ? "capture" : focusedField()?.keepsEscape ? "editor" : focusedField() ? "text" : "default"}:${keys}:${dialogOpen()}`;
};

/** The bridge for the app window's lifetime: mount it once, off phones. */
export function ShortcutBridge() {
  const stop = installShortcutBridge();
  let focus = shortcutFocus();
  effect(() => {
    const next = shortcutFocus();
    if (next === focus) return;
    focus = next;
    resyncInstalled?.();
  });
  cleanup(stop);
  return null;
}

let resyncInstalled: (() => void) | null = null;

/** Starts the bridge once; returns its stop. */
export function installShortcutBridge(): () => void {
  if (installed) return installed;
  let unbind: (() => void) | null = null;
  let disarm: (() => void) | null = null;
  let scheduled = false;
  let stopped = false;

  const clearPrefix = () => {
    disarm?.();
    disarm = null;
  };

  const arm = (leader: string, sequences: { actionId: ShortcutActionId; second: string }[]) => {
    clearPrefix();
    const bindings: Record<string, () => void> = {
      escape: clearPrefix,
    };
    // The second chord also counts with the leader's modifiers still held (Cmd+K, Cmd+B for
    // `mod+k b`), as the dispatcher's held-sequence match.
    const held = leader.split("+").slice(0, -1);
    for (const { second } of sequences) {
      const run = () => {
        const matching = sequences.filter((sequence) => sequence.second === second);
        clearPrefix();
        for (const { actionId } of matching) if (invoke(actionId, `${leader} ${second}`)) return;
      };
      bindings[second] = run;
      const secondParts = second.split("+");
      const withHeld = [...new Set([...held, ...secondParts.slice(0, -1)]), secondParts[secondParts.length - 1]].join("+");
      if (withHeld !== second && !(withHeld in bindings)) bindings[withHeld] = run;
    }
    // An armed sequence's second chord is consumed even in a text field: a bare `c` or
    // Backspace that completes `mod+k c` must not also type or delete there. Keys that are
    // not a second chord stay unbound and reach the field.
    const stop = bindAccepted(bindings, { when: "always" });
    const timer = setTimeout(clearPrefix, SEQUENCE_TIMEOUT_MS);
    disarm = () => {
      clearTimeout(timer);
      stop();
    };
  };

  const sync = () => {
    scheduled = false;
    if (stopped) return;
    unbind?.();
    unbind = null;
    clearPrefix();
    const captured = capturedShortcutKeys();
    if (captured === null) return;
    const overrides = useUIStore.getState().shortcutOverrides;
    const singles = new Map<string, ShortcutActionId[]>();
    const leaders = new Map<string, { actionId: ShortcutActionId; second: string }[]>();
    for (const actionId of shortcutRegistry.actionIds()) {
      const combo = getEffectiveShortcutCombo(actionId, overrides).trim();
      if (!combo) continue;
      const chords = combo.split(/\s+/).map(toNshChord);
      // An open dialog closes on Escape, as React's Base UI dialog does before the dispatcher
      // hears the key; a bound Escape is consumed even when its handler declines, so the engine
      // would never ask the top dialog to close.
      if (chords.length === 1 && chords[0] === "escape" && dialogOpen()) continue;
      if (chords.length === 1) singles.set(chords[0], [...(singles.get(chords[0]) ?? []), actionId]);
      else if (chords.length === 2) leaders.set(chords[0], [...(leaders.get(chords[0]) ?? []), { actionId, second: chords[1] }]);
    }
    const field = focusedField();
    const bindings: Record<string, () => void> = {};
    for (const keystroke of new Set([...singles.keys(), ...leaders.keys()])) {
      // A chord the focused field owns never reaches its handler: the field takes it first.
      if (captured?.has(keystroke)) continue;
      bindings[keystroke] = () => {
        if (keystroke === "escape" && closeShownHint()) return;
        // Single-chord handlers get the key first; a decline lets the chord lead a sequence.
        for (const actionId of singles.get(keystroke) ?? []) if (invoke(actionId, keystroke)) return;
        const sequences = leaders.get(keystroke);
        if (sequences && !shortcutRegistry.isSuspended()) arm(keystroke, sequences);
        else if (keystroke === "escape" && !field?.keepsEscape) closeTopLayer();
      };
    }
    const passThrough = field !== null;
    if (field?.keepsEscape && !dialogOpen() && !captured?.has("escape")) bindings.escape ??= () => undefined;
    const consumed = (keystroke: string) => firesInTextField(keystroke) || (keystroke === "escape" && field?.keepsEscape === true);
    const groups: { when: "always" | "auto"; bindings: Record<string, () => void> }[] = [
      { when: "always", bindings: {} },
      { when: "auto", bindings: {} },
    ];
    for (const [keystroke, handler] of Object.entries(bindings)) {
      const answers = singles.get(keystroke)?.some((actionId) => ANSWERS_A_CARD.has(actionId)) === true;
      groups[answers || consumed(keystroke) ? 0 : 1].bindings[keystroke] = handler;
    }
    const stops: (() => void)[] = [];
    for (const { when, bindings: group } of groups) {
      // An app chord in a field is consumed (see firesInTextField); the rest pass keys on in a field.
      const options = when === "always" ? { passThrough: false, when } : { passThrough };
      stops.push(bindAccepted(group, options));
    }
    unbind = () => stops.forEach((stop) => stop());
  };

  // Registrations come and go with components; rebind once per turn after them.
  const resync = () => {
    if (scheduled || stopped) return;
    scheduled = true;
    queueMicrotask(sync);
  };
  const register = shortcutRegistry.register.bind(shortcutRegistry);
  shortcutRegistry.register = (actionId, handler) => {
    const remove = register(actionId, handler);
    resync();
    return () => {
      remove();
      resync();
    };
  };
  const unsubscribe = useUIStore.subscribe((state, previous) => {
    if (state.shortcutOverrides !== previous.shortcutOverrides) resync();
  });
  sync();
  resyncInstalled = resync;

  installed = () => {
    stopped = true;
    installed = null;
    resyncInstalled = null;
    unsubscribe();
    shortcutRegistry.register = register;
    clearPrefix();
    unbind?.();
  };
  return installed;
}
