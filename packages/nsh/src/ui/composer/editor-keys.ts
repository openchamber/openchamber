import { computed, effect, keymap, untracked } from "nsh";

import { shouldSubmitEnter } from "@/components/chat/composer/keyboardPolicy";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { cardTakesKey } from "../permission-keys";

const LIST_CHORDS = ["mod+p", "ctrl+p", "mod+n", "ctrl+n"];

type ListKey = "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape";
type HostList = { onKey: (key: ListKey) => boolean | void; takesKeys: () => boolean };

export type EditorKeysOptions = {
  focused: () => boolean;
  mobile: () => boolean;
  expanded: () => boolean;
  shell: () => boolean;
  choiceOffered: () => boolean;
  hostList: () => HostList | undefined;
  hostListOpen: () => boolean;
  ownListOpen: () => boolean;
  recallsUp: () => boolean;
  recallsDown: () => boolean;
  send: (direct?: boolean) => void;
  newline: () => void;
  continueLine: () => void;
  recall: (step: -1 | 1) => void;
  keepInline: () => void;
  leaveShell: () => void;
  closeOwnList: () => void;
  collapse: () => void;
  onEscape: () => (() => void) | undefined;
};

export function bindEditorKeys(options: EditorKeysOptions) {
  const enterToSend = select(useUIStore, (state) => state.enterToSend);
  const enterToSendConfigured = select(useUIStore, (state) => state.enterToSendConfigured);
  const mobileReturnKeySends = select(useUIStore, (state) => state.mobileReturnKeySends);
  const enterSends = () => shouldSubmitEnter({
    isMobile: options.mobile(),
    isDesktopExpanded: !options.mobile() && options.expanded(),
    enterToSend: enterToSend(),
    enterToSendConfigured: enterToSendConfigured(),
    returnKeySends: mobileReturnKeySends(),
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
  });
  const hostListTakesKeys = () => options.hostListOpen() && options.hostList()?.takesKeys() !== false;
  const listTakesKeys = () => options.ownListOpen() || hostListTakesKeys();

  const escape = computed((): (() => void) | null => {
    if (!options.focused()) return null;
    if (options.choiceOffered()) return options.keepInline;
    if (options.shell()) return options.leaveShell;
    if (options.hostListOpen()) return () => void options.hostList()?.onKey("Escape");
    if (options.ownListOpen()) return options.closeOwnList;
    return options.onEscape() ?? (options.expanded() ? options.collapse : null);
  });
  effect(() => {
    const run = escape();
    if (run) return keymap.bind("escape", run, { when: "always", forFocus: true, overFocused: true });
  });
  effect(() => {
    if (!options.choiceOffered() || options.focused()) return;
    return keymap.bind("escape", options.keepInline, { when: "always" });
  });

  const recallsUp = computed(() => !listTakesKeys() && options.recallsUp());
  const recallsDown = computed(() => !listTakesKeys() && options.recallsDown());
  effect(() => {
    if (recallsUp()) return keymap.bind("up", () => options.recall(-1), { when: "always", repeat: true });
  });
  effect(() => {
    if (recallsDown()) return keymap.bind("down", () => options.recall(1), { when: "always", repeat: true });
  });

  effect(() => {
    if (options.focused() && !cardTakesKey("alt+enter")) return keymap.bind("alt+enter", options.newline, { when: "always", repeat: true });
  });
  effect(() => {
    if (options.focused() && !listTakesKeys() && !cardTakesKey("shift+enter")) return keymap.bind("shift+enter", options.continueLine, { when: "always", repeat: true });
  });
  effect(() => {
    if (!options.focused()) return;
    const send = () => options.send(true);
    const chords = ["ctrl+enter", "cmd+enter"].filter((chord) => !cardTakesKey(chord));
    if (chords.length > 0) return keymap.bind(Object.fromEntries(chords.map((chord) => [chord, send])), { when: "always" });
  });

  effect(() => {
    const list = options.hostList();
    if (!list || !options.hostListOpen() || !list.takesKeys()) return;
    const tab = () => void list.onKey("Tab");
    return keymap.bind({
      up: () => void list.onKey("ArrowUp"),
      down: () => void list.onKey("ArrowDown"),
      enter: () => {
        if (list.onKey("Enter") !== false) return;
        if (untracked(enterSends)) options.send();
        else options.newline();
      },
      "shift+enter": () => {
        if (list.onKey("Enter") === false) options.newline();
      },
      tab,
      "shift+tab": tab,
    }, { when: "always", repeat: true });
  });
  effect(() => {
    const list = options.hostList();
    if (!list || !options.hostListOpen() || !list.takesKeys()) return;
    return keymap.bind({
      "ctrl+n": () => void list.onKey("ArrowDown"),
      "ctrl+p": () => void list.onKey("ArrowUp"),
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const ownedChords = () => [...(listTakesKeys() ? LIST_CHORDS : []), ...(escape() || options.choiceOffered() ? ["escape"] : [])];
  return { enterSends, listTakesKeys, ownedChords };
}
