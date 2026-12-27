import { effect, keymap, signal, View } from "nsh";
import type { Accessor } from "nsh";

import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";

import { focusedField } from "../../host/focus";
import { pressSurface, surfaceTakesShortcut } from "../../host/pressed-surface";
import { rememberChatColumn } from "../composer/composer-key-redirect";
import { toNshChord } from "../../host/shortcut-bridge";
import { select } from "../../state/bind";
import { trace } from "../../testbuild/trace";
import { ChatSearchBar } from "../../ui/chat-search-bar";
import { loadSearchHits } from "./search-hits";
import type { SearchScrollNode } from "./search-scroll-node";

export function createChatSearch(input: {
  sessionId: Accessor<string | null>;
  active: Accessor<boolean>;
  besideSession?: string;
  scrollNode: SearchScrollNode;
  onTakeViewport: () => void;
  testID?: string;
}) {
  const surface = Symbol("chat");
  const enabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const focused = signal(false);
  const search = signal<{ sessionId: string; request: number } | null>(null);
  let request = 0;

  effect(() => {
    input.sessionId();
    search.set(null);
  });
  effect(() => {
    const sessionId = input.sessionId();
    const takesShortcut = surfaceTakesShortcut(surface, focused());
    if (!sessionId || !input.active() || !enabled() || !takesShortcut) return;
    const combo = getEffectiveShortcutCombo("find_in_file", shortcutOverrides()).trim();
    if (!combo || /\s/.test(combo)) return;
    const chord = toNshChord(combo);
    trace("chat-focus", "find-bound", { session: sessionId, chord, t: Date.now() });
    return keymap.bind(chord, () => {
      trace("chat-focus", "find-fired", { session: sessionId, t: Date.now() });
      search.set({ sessionId, request: ++request });
    }, { when: "always", overFocused: focused() || focusedField() !== null });
  });

  return {
    surface: {
      onFocusIn: () => {
        rememberChatColumn(input.besideSession ?? null);
        focused.set(true);
      },
      onFocusOut: () => focused.set(false),
      onTouchStartCapture: () => {
        rememberChatColumn(input.besideSession ?? null);
        pressSurface(surface);
      },
    },
    bar: () => {
      const sessionId = input.sessionId();
      return sessionId && enabled() && search()?.sessionId === sessionId ? (
        <View testID={input.testID} class="absolute end-3 top-2 z-20" style={{ pointerEvents: "box-none" }}>
          <ChatSearchBar
            sessionId={sessionId}
            scrollNode={input.scrollNode}
            searchResults={loadSearchHits}
            focusRequest={search()?.request ?? 0}
            onTakeViewport={input.onTakeViewport}
            onClose={() => search.set(null)}
          />
        </View>
      ) : null;
    },
  };
}
