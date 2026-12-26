import { cleanup, effect, signal, untracked } from "nsh";

import { captureRuntimeInstance } from "../state/runtime-switch";

type Options = {
  alwaysExpanded: () => boolean;
  draftKey: () => string;
  overlayOpen: () => boolean;
  holdOpen: () => boolean;
  focusEditor: () => void;
  exitFullscreen: () => void;
};

/** React `MobileComposerHolders`: what keeps the phone composer expanded besides focus and dictation. */
export type MobileComposerHolders = {
  controlsPanelOpen: boolean;
  attachMenuOpen: boolean;
  draftPickerOpen: boolean;
  referencePickerOpen: boolean;
  promptHistorySearchOpen: boolean;
  isDragging: boolean;
  choicePending: boolean;
  systemPickerOpen: boolean;
};

/** React splits the holders: these also count as an overlay, so closing them returns focus to the editor. */
export const overlayHolders = (holders: Partial<MobileComposerHolders>) =>
  Boolean(holders.controlsPanelOpen || holders.attachMenuOpen || holders.referencePickerOpen);

export const anyHolder = (holders: Partial<MobileComposerHolders>) =>
  Boolean(overlayHolders(holders) || holders.draftPickerOpen || holders.promptHistorySearchOpen || holders.isDragging || holders.choicePending || holders.systemPickerOpen);

type Hold = { holders: () => Partial<MobileComposerHolders> };

// MobilePillComposer takes this shell as `mobileShell`: the prompt tap expands through it and its
// dictationActive / dictationSendHeld props forward to onDictationActiveChange / holdDictationSend.
// Panel holds: a screen that draws panels over the composer registers them with `hold(() => holders)`
// (React `holders`), and the composer stays expanded while any is set; the controls panel, attach
// menu and reference picker also count as overlays, so closing them returns focus to the editor.
// renderComposerForm registers its own (history search, drag, paste choice) plus the `mobileHolders`
// its owner passes, and forwards the shell to the pill. `overlayOpen` / `holdOpen` stay for screens
// without a form. Left: the live composer (ui/composer/Composer.tsx) registers no holds yet, and
// MobileChat keeps it always expanded; React's overlay-host busy signal and skipNextOverlayCloseRestore
// have no NSH counterpart, so the owner's `overlayOpen` stands in for sheets it opens.
const RECENT_BLUR_MS = 800;
const RESTORE_FOCUS_MS = 180;
const COLLAPSE_MS = 250;

const composersInUse = signal<readonly (() => boolean)[]>([]);

export const phoneComposerInUse = () => composersInUse().some((inUse) => inUse());

export function createMobileComposerShell(options: Options) {
  const expanded = signal(untracked(options.alwaysExpanded));
  const focused = signal(false);
  const dictationActive = signal(false);
  const dictationSendHeld = signal(false);
  let lastBlur = -Infinity;
  let restoreFocus: (() => boolean) | null = null;
  const captureDraft = (key: string) => {
    const sameRuntime = captureRuntimeInstance();
    return () => options.draftKey() === key && sameRuntime();
  };
  let disposed = false;
  const holds = signal<readonly Hold[]>([]);
  const held = (pick: (holders: Partial<MobileComposerHolders>) => boolean) => holds().some((entry) => pick(entry.holders()));
  const overlayOpen = () => options.overlayOpen() || held(overlayHolders);

  effect(() => {
    if (options.alwaysExpanded()) expanded.set(true);
  });
  effect(() => {
    const key = options.draftKey();
    if (overlayOpen()) {
      if (!restoreFocus && (focused() || Date.now() - lastBlur < RECENT_BLUR_MS)) restoreFocus = captureDraft(key);
      return;
    }
    if (!restoreFocus) return;
    const timer = setTimeout(() => {
      const restore = restoreFocus;
      restoreFocus = null;
      if (restore?.()) options.focusEditor();
    }, RESTORE_FOCUS_MS);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (!expanded() || options.alwaysExpanded() || focused() || overlayOpen() || options.holdOpen() || held(anyHolder) || dictationActive() || dictationSendHeld()) return;
    const timer = setTimeout(() => {
      expanded.set(false);
      options.exitFullscreen();
    }, COLLAPSE_MS);
    return () => clearTimeout(timer);
  });
  const inUse = () => focused() || (expanded() && !options.alwaysExpanded());
  composersInUse.set([...untracked(composersInUse), inUse]);
  cleanup(() => {
    disposed = true;
    composersInUse.set(untracked(composersInUse).filter((other) => other !== inUse));
  });

  return {
    expanded,
    focused,
    dictationActive,
    expand() {
      const current = captureDraft(untracked(options.draftKey));
      expanded.set(true);
      queueMicrotask(() => {
        if (!disposed && current() && untracked(expanded)) options.focusEditor();
      });
    },
    onFocusChange(next: boolean) {
      if (!next && untracked(focused)) lastBlur = Date.now();
      focused.set(next);
    },
    onDictationActiveChange(active: boolean) {
      if (active) expanded.set(true);
      dictationActive.set(active);
    },
    holdDictationSend: dictationSendHeld.set,
    cancelOverlayCloseRestore() { restoreFocus = null; },
    /** Keeps the composer expanded while the holders say so; returns the release. */
    hold(holders: () => Partial<MobileComposerHolders>) {
      const entry: Hold = { holders };
      holds.set([...untracked(holds), entry]);
      return () => holds.set(untracked(holds).filter((other) => other !== entry));
    },
  };
}
