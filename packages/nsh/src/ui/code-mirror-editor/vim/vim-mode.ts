import { computed, effect, signal, untracked } from "nsh";
import type { EditorKeyCapture, EditorRef, EditorSearch } from "nsh/base";

import { isIgnoredInVim, spelled, vimCaptureKeys, vimKeyOf } from "./vim-keys";
import type { VimSession, VimStatus } from "./vim-session";
import type { VimLayout } from "./vim-view";

type VimModule = typeof import("./vim-session");

type Options = {
  enabled: () => boolean;
  editor: () => EditorRef | undefined;
  path: () => string;
  readOnly: () => boolean;
  mappings: () => string;
  caretHeight: () => number;
  onUnusedKey: (keystroke: string) => void;
};

const layoutOf = ({ layout }: EditorKeyCapture): VimLayout | undefined => layout && {
  lineHeight: layout.lineHeight, charWidth: layout.charWidth, width: layout.size.width, height: layout.size.height,
  scrollTop: layout.scrollTop, contentHeight: layout.contentHeight,
  rows: layout.rowStarts.map((from, index) => ({ from, top: layout.rowTops[index] })),
};

const NEW_UNDO_STEP_MS = 500;

const attempt = (work: () => boolean, failed: boolean): boolean => {
  try {
    return work();
  } catch (error) {
    console.error("[vim] A key or a change failed", error);
    return failed;
  }
};

class VimRun {
  private waiting: EditorKeyCapture[] = [];
  private session: VimSession | null = null;
  private lastId = 0;
  private typed: { text: string; since: number; last: number } | null = null;
  private stopped = false;

  constructor(private vim: VimModule | null, private options: Options, private view: () => EditorRef | undefined,
    private onStatus: (status: VimStatus) => void, private onHighlight: (search: EditorSearch | null) => void) {}

  load(vim: VimModule) {
    if (this.stopped) return;
    this.vim = vim;
    this.waiting.splice(0).forEach((event) => this.take(event));
  }

  take(event: EditorKeyCapture) {
    if (this.stopped) return;
    if (!this.vim) {
      this.waiting.push(event);
      return;
    }
    this.lastId = event.id;
    const { key } = event;
    if (key === undefined) {
      const session = this.session ??= this.start(this.vim, event);
      const { value = null, selections } = event;
      const since = value !== null && this.typed?.text === value ? this.typed.since : undefined;
      if (value !== null) this.typed = null;
      this.answer(attempt(() => { session.sync(value, selections, since); return false; }, false));
      return;
    }
    const { session } = this;
    if (!session) return;
    if (event.pasted) this.answer(attempt(() => session.paste(key), true));
    else if (isIgnoredInVim(key) && !event.typed) this.answer(true);
    else {
      const handled = attempt(() => session.key(event.typed ? { key } : vimKeyOf(key), layoutOf(event)), true);
      this.answer(handled);
      if (!handled && !event.typed) this.options.onUnusedKey(key);
    }
  }

  changed(text: string) {
    const { session, typed } = this;
    if (!session || this.stopped) return;
    if (session.holds(text)) {
      this.typed = null;
      return;
    }
    const now = Date.now();
    const paused = typed !== null && now - typed.last > NEW_UNDO_STEP_MS;
    if (paused) attempt(() => { session.sync(typed.text, [], typed.since); return true; }, true);
    this.typed = { text, since: typed && !paused ? typed.since : now, last: now };
  }

  leaveMode() {
    this.session?.leaveMode();
    this.answer(true);
  }

  blurred() {
    this.session?.blurred();
  }

  setReadOnly(readOnly: boolean) {
    this.session?.view.setReadOnly(readOnly);
  }

  stop(keepHistory: boolean) {
    this.stopped = true;
    const { session } = this;
    if (!session) return;
    const view = this.view();
    if (!keepHistory || !view) {
      session.destroy();
      return;
    }
    void view.value().then((text) => {
      session.sync(text, [], this.typed?.text === text ? this.typed.since : undefined);
      view.setHistory(session.history());
    }).finally(() => session.destroy());
  }

  private start(vim: VimModule, { value = "", history }: EditorKeyCapture): VimSession {
    const path = untracked(this.options.path);
    const session = new vim.VimSession({
      text: value, history, readOnly: untracked(this.options.readOnly), language: vim.languageByExtension(path),
      onStatus: this.onStatus,
      onHighlight: (query) => this.onHighlight(query && { query: query.search, caseSensitive: query.caseSensitive, regex: query.regexp }),
      onFocus: () => this.view()?.focus(),
      onFlush: () => this.answer(true),
    });
    if (!vim.languageByExtension(path)) {
      void vim.loadLanguageByExtension(path).then((language) => { if (language) session.view.setLanguage(language); });
    }
    return session;
  }

  private answer(handled: boolean) {
    if (!this.session || this.stopped) return;
    this.view()?.answerKey({ id: this.lastId, blockCaretHeight: untracked(this.options.caretHeight), ...this.session.answer(handled) });
  }
}

export function createVimMode(options: Options) {
  const failed = signal(false);
  const status = signal<VimStatus | null>(null);
  const highlight = signal<EditorSearch | null>(null);
  const on = computed(() => options.enabled() && !failed());
  const captureKeys = computed(() => (on() ? vimCaptureKeys(options.mappings()) : undefined));
  let vim: VimModule | null = null;
  let current: VimRun | null = null;
  effect(() => {
    if (!on()) return;
    const run = new VimRun(vim, options, options.editor, status.set, highlight.set);
    current = run;
    if (!vim) {
      void import("./vim-session").then((loaded) => {
        vim = loaded;
        loaded.syncVimMappings(untracked(options.mappings));
        run.load(loaded);
      }, (error) => {
        console.error("[vim] Vim mode did not load", error);
        failed.set(true);
      });
    }
    return () => {
      current = null;
      run.stop(!untracked(options.enabled));
      status.set(null);
      highlight.set(null);
    };
  });
  effect(() => {
    const mappings = options.mappings();
    if (on()) vim?.syncVimMappings(mappings);
  });
  effect(() => {
    const readOnly = options.readOnly();
    current?.setReadOnly(readOnly);
  });
  return {
    captureKeys, status, highlight,
    takes: (keystroke: string) => captureKeys()?.includes(spelled(keystroke)) === true,
    onKeyCapture: (event: EditorKeyCapture) => current?.take(event),
    changed: (text: string) => current?.changed(text),
    leaveMode: () => current?.leaveMode(),
    blurred: () => current?.blurred(),
  };
}
