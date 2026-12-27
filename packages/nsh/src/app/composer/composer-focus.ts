import { cleanup, effect, untracked } from "nsh";

import { setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { useInputStore, type ComposerAddress } from "@/sync/input-store";

import type { ComposerApi } from "../../ui/composer/Composer";
import { KeepAliveVisible } from "../../ui/keep-alive/keep-alive";
import { renamingSession } from "../../ui/session-row-rename";
import { pageHoldsFocus } from "../../web/page/start/first-focus";
import { setComposerKeyRedirect, setPinnedKeyRedirect } from "./composer-key-redirect";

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
      if (editor) return setPinnedKeyRedirect(pinned, (event) => editor.redirectKey(event));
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
      add: (text) => untracked(() => options.setText(editor, `${editor.text()}${text}`)),
      replaces: (from, to) => untracked(() => { if (editor.text() === from) options.setText(editor, to); }),
      shows: () => untracked(() => options.chatOpen() ? "session" : options.draftOpen() ? "draft" : null),
    });
    return () => setComposerKeyRedirect(null);
  });

  effect(() => {
    const editor = api();
    if (options.mobile || !editor || !options.chatOpen() || !visible()) return;
    const timer = setTimeout(() => {
      if (!pageHoldsFocus() && !untracked(renamingSession)) editor.focus();
    }, 0);
    return () => clearTimeout(timer);
  });

  let draftFocusTaken = false;
  effect(() => {
    const editor = api();
    if (draftFocusTaken || !editor || !options.draftOpen()) return;
    draftFocusTaken = true;
    untracked(() => queueMicrotask(() => editor.focus()));
  });
}
