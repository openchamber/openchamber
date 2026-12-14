# Popup scroller ref

`src/ported/components/ui/popup-scroller-ref.ts` exports `usePopupScrollerRef`, replacing the DOM popup element with its native `ScrollRef`. Use under `useHook` when a context menu or session menu slot needs to share its scroll surface with the caller. The tuple retains the current handle and the callback that also attaches the caller's object or callback ref.

NSH ref callbacks supply the handle on attach. If the scroller is conditionally removed while the hook stays mounted, its owner calls the returned callback with `null` or saves and calls the cleanup returned on attach. Hook disposal releases the last attachment as well. No direct React test file exists for this helper.
