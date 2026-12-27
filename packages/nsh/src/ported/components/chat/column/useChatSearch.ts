import React from "react";
import { keymap, platform } from "nsh";
import type { ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { isVSCodeRuntime } from "@/lib/desktop";
import { getEffectiveShortcutCombo, keyToShortcutToken, parseShortcut, UNASSIGNED_SHORTCUT, type ShortcutCombo } from "@/lib/shortcuts";
import { focusedField } from "../../../../host/focus";

const KEYSTROKE_KEYS: Record<string, string> = {
  comma: ",",
  period: ".",
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
};

const KEYSTROKE_MODIFIERS: Record<string, string> = {
  mod: "mod",
  shift: "shift",
  alt: "alt",
  ctrl: "ctrl",
  super: "cmd",
};

const isApplePlatform = () => platform.os === "macos" || platform.os === "ios";

/**
 * The keymap keystroke of a single-chord shortcut, or null when React's eventMatchesShortcut
 * would never match it: unassigned, empty, several chords, Super on Apple platforms.
 */
export const shortcutKeystroke = (combo: ShortcutCombo): string | null => {
  const parsed = parseShortcut(combo);
  if (!parsed || parsed.chords.length !== 1) return null;
  const chord = parsed.chords[0];
  if (!chord || !chord.key || chord.key === UNASSIGNED_SHORTCUT) return null;
  if (chord.modifiers.has("super") && isApplePlatform()) return null;
  const token = keyToShortcutToken(chord.key);
  const modifiers = [...chord.modifiers].map((modifier) => KEYSTROKE_MODIFIERS[modifier] ?? modifier);
  return [...modifiers, KEYSTROKE_KEYS[token] ?? token].join("+");
};

/**
 * The chat's find shortcut opens message search when the chat holds the focus, or when nothing
 * holds it and the last press landed in the chat, as React decides from `document.activeElement`
 * and a capturing `pointerdown` on the document. NSH reports neither globally: the chat's root
 * view spreads `chatRootHandlers`, which follow the focus coming into and leaving it
 * (`onFocusIn` / `onFocusOut`) and the presses that start inside it (`onTouchStartCapture`), and
 * a focused text field anywhere comes from `focusedField()`. A press outside the chat that moves
 * no focus is not seen; leaving the chat with the focus clears the press instead.
 *
 * React lets the shortcut go on to the page when the chat does not take it. A keymap binding
 * consumes its key, so it exists only while the chat would take it.
 */
export const useChatSearch = ({
  active,
  currentSessionId,
}: {
  active: boolean;
  currentSessionId: string | null;
}) => {
  const chatRootRef = React.useRef<ViewRef | null>(null);
  const [focusInside, setFocusInside] = React.useState(false);
  const [lastPressedInside, setLastPressedInside] = React.useState(false);
  const [chatSearch, setChatSearch] = React.useState({ open: false, focusRequest: 0 });
  const [chatSearchSessionId, setChatSearchSessionId] = React.useState(currentSessionId);
  if (chatSearchSessionId !== currentSessionId) {
    setChatSearchSessionId(currentSessionId);
    if (chatSearch.open) setChatSearch((current) => ({ ...current, open: false }));
  }
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const messageSearchEnabled = useUIStore((state) => state.messageSearchEnabled);
  // A signal read: the hooks layer renders the hook again when the focused field changes.
  const fieldFocused = focusedField() !== null;
  const unfocused = !focusInside && !fieldFocused;
  const takesShortcut = unfocused ? lastPressedInside : focusInside;
  React.useEffect(() => {
    if (!active || !currentSessionId || !messageSearchEnabled || isVSCodeRuntime()) return;
    if (!takesShortcut) return;
    const keystroke = shortcutKeystroke(getEffectiveShortcutCombo("find_in_file", shortcutOverrides));
    if (!keystroke) return;
    const onKey = () => {
      if (!chatRootRef.current) return;
      setChatSearch((current) => ({ open: true, focusRequest: current.focusRequest + 1 }));
    };
    try {
      return keymap.bind(keystroke, onKey, { when: "always" });
    } catch {
      // A keystroke the keymap refuses (one the platform keeps) never reaches the page either.
      return;
    }
  }, [active, currentSessionId, messageSearchEnabled, shortcutOverrides, takesShortcut]);
  const closeChatSearch = React.useCallback(() => {
    setChatSearch((current) => ({ ...current, open: false }));
  }, []);
  const chatRootHandlers = React.useMemo(() => ({
    onFocusIn: () => setFocusInside(true),
    onFocusOut: () => {
      setFocusInside(false);
      setLastPressedInside(false);
    },
    onTouchStartCapture: () => setLastPressedInside(true),
  }), []);

  return { chatRootRef, chatRootHandlers, chatSearch, messageSearchEnabled, closeChatSearch };
};
