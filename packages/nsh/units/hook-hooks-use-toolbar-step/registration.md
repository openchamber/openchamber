# Toolbar folding subscription

`src/ported/hooks/useToolbarStep.ts` replaces `hasAttribute` and `MutationObserver` with the native toolbar's per-step snapshot and subscription. Supply a stable ref with `{ hasStep, subscribeStep }` backed by the toolbar's computed folding state. It subscribes only while watched, keeps the last result when closed, and reads the current result on reopening. The hook runs under `useHook`.

`diff-view-options-menu` and `git-header` use this port when their menus watch the Review action. The React test in `useSettledFlag.test.tsx` that folds Review while the menu is open is covered by `tests/ported/hooks/useToolbarStep.test.tsx`. The other React case tests the independent `useSettledFlag` hook.
