# Drawn page input

`browser-pane` should import `usePageDrawn` from `packages/nsh/src/ported/components/browser/usePageDrawn.ts` and host it under `useHook`. The stage and page refs are native `ViewRef`s. The caller still reveals the drawable stage without remounting its page and supplies the actual compositor's two-frame check. An app layout event alone does not prove the embedded page is drawn.

The native input owner supplies `subscribeUserInput` for real user pointer/key activity, excluding synthetic page input. `captureFocusRestore` captures the current app focus only when it is outside the page. Its returned function checks that the old target still exists, focus changed, and the page does not own focus before restoring it without scrolling. The hook calls this only when no user input occurred and always releases the input listener and stage.

The absolute deadline starts before revealing the page and is passed unchanged to the caller. If the frame check itself consumes the deadline, input is skipped. The driver must still reject all late input and enforce focus ownership; promise settlement does not cancel the underlying input operation. The test ports `usePageDrawn.test.tsx` and also checks user focus, undrawn frames, and frame waits that consume the deadline.
