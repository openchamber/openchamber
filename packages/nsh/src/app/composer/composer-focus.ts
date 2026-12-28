import { cleanup, computed, effect, untracked } from "nsh";

import { setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { useInputStore, type ComposerAddress } from "@/sync/input-store";

import type { ComposerApi } from "../../ui/composer/Composer";
import { KeepAliveVisible } from "../../ui/keep-alive/keep-alive";
import { renamingSession } from "../../ui/session-row-rename";
import { firstChatShown, watchEarlyField } from "../../web/page/start/early-field";
import { pageHoldsFocus } from "../../web/page/start/first-focus";
import { setComposerKeyRedirect, setPinnedKeyRedirect, takeFirstKeys } from "./composer-key-redirect";

export function bindComposerAddress(inline: () => ComposerAddress["inline"], attachments: () => ComposerAddress["attachments"]) {
  effect(() => {
    const address = { inline: inline(), attachments: attachments() };
    untracked(() => useInputStore.getState().setComposerAddress(address));
  });
  cleanup(() => useInputStore.getState().setComposerAddress(null));
}

export function bindComposerFocus(options: {
  api: () => ComposerApi | null;
  mobile: boolean;
  pinned: string | null;
  chatOpen: () => boolean;
  draftOpen: () => boolean;
  focusEditor: () => void;
  setText: (editor: ComposerApi, text: string) => void;
}) {
  const { api } = options;
  const visible = KeepAliveVisible();

  const { pinned } = options;
  if (pinned !== null) {
    effect(() => {
      const editor = api();
      if (editor) return setPinnedKeyRedirect(pinned, { takes: (event) => editor.redirectKey(event), wants: () => editor.wantsLetters() });
    });
    return;
  }

  effect(() => {
    if (api()) setComposerFocusForwarder(options.focusEditor);
  });
  cleanup(() => setComposerFocusForwarder(null));

  effect(() => {
    const editor = api();
    if (!editor) return;
    setComposerKeyRedirect({
      takes: (event) => editor.redirectKey(event),
      wants: () => editor.wantsLetters(),
      add: (text) => untracked(() => options.setText(editor, `${editor.text()}${text}`)),
      types: (text, removed, focus, waits) => editor.typeFirst(text, removed, focus && untracked(visible), waits),
      replaces: (from, to) => untracked(() => { if (editor.text() === from) options.setText(editor, to); }),
      shows: () => untracked(() => options.chatOpen() ? "session" : options.draftOpen() ? "draft" : null),
    });
    return () => setComposerKeyRedirect(null);
  });

  effect(() => {
    if (api() && (options.chatOpen() || options.draftOpen())) takeFirstKeys();
  });

  effect(() => {
    const editor = api();
    if (options.mobile || !editor || !options.chatOpen() || !visible()) return;
    const timer = setTimeout(() => {
      if (!pageHoldsFocus() && !untracked(renamingSession)) editor.focus();
    }, 0);
    return () => clearTimeout(timer);
  });

  const isDraftOpen = computed(() => options.draftOpen());
  effect(() => {
    const editor = api();
    if (!editor) return;
    if (isDraftOpen()) return watchEarlyField();
    if (options.chatOpen()) firstChatShown(() => editor.focus());
  });

  let draftFocusTaken = false;
  effect(() => {
    const editor = api();
    if (draftFocusTaken || !editor || !options.draftOpen()) return;
    draftFocusTaken = true;
    untracked(() => queueMicrotask(() => editor.focus()));
  });
}
