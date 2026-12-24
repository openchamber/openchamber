import { cleanup, context, effect, untracked } from "nsh";

import { setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { useInputStore, type ComposerAddress } from "@/sync/input-store";

import type { ComposerApi } from "../../ui/composer/Composer";
import { KeepAliveVisible } from "../../ui/keep-alive/keep-alive";
import { renamingSession } from "../../ui/session-row-rename";
import { setComposerKeyRedirect } from "./composer-key-redirect";

export const TakesAppInput = context(true);

export function bindComposerAddress(inline: () => ComposerAddress["inline"], attachments: () => ComposerAddress["attachments"]) {
  effect(() => {
    const address = { inline: inline(), attachments: attachments() };
    untracked(() => useInputStore.getState().setComposerAddress(address));
  });
  cleanup(() => useInputStore.getState().setComposerAddress(null));
}

export function bindComposerFocus(options: {
  takesAppInput: boolean;
  api: () => ComposerApi | null;
  mobile: boolean;
  chatOpen: () => boolean;
  draftOpen: () => boolean;
  focusEditor: () => void;
}) {
  const { api } = options;
  const visible = KeepAliveVisible();

  if (options.takesAppInput) {
    effect(() => {
      if (api()) setComposerFocusForwarder(options.focusEditor);
    });
    cleanup(() => setComposerFocusForwarder(null));

    effect(() => {
      const editor = api();
      if (!editor) return;
      setComposerKeyRedirect((event) => editor.redirectKey(event));
      return () => setComposerKeyRedirect(null);
    });
  }

  effect(() => {
    const editor = api();
    if (options.mobile || !editor || !options.chatOpen() || !visible()) return;
    const timer = setTimeout(() => {
      if (!untracked(renamingSession)) editor.focus();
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
