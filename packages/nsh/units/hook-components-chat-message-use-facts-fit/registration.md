# Assistant footer facts fitting

`packages/nsh/src/ported/components/chat/message/useFactsFit.ts` keeps the three exports. The hook still takes a read-only ref and returns nothing, but its target is a native measurements contract instead of an HTMLElement.

- The caller measures the unconstrained model label and each fact independently, including each fact's separator, margins, and padding. `availableWidth` is the budget left after the sibling footer controls. A missing model returns no measurements. The fitter publishes the complete hidden set at once, leaving one point of tolerance and removing lower priority facts first.
- Expose the row's text or measurement revision through `contentKey` so unrelated renders do not remeasure. Provide a subscription that invalidates when the row's available width, the enclosing footer, or the font metrics change. A native caller can write geometry into signals from `onLayout` and notify after the measurements are current. Keep the intrinsic widths even while a fact is hidden so widening can restore it.
- For `assistant-message-body`, call `useHook(() => useFactsFit({ current: target() }))` with the current footer target. For the direct `assistant-facts` integration, call `fitFacts(target)` at attachment and after content changes and retain the cleanup returned by `observeFactsResizes(target)`. There is no DOM adapter to share between these call sites.

The original tests map to mount/unmount, stable versus changed text, enclosing footer width changes, and font changes. The native fixture exercises notification ordering and subscriptions; caller integration still has to supply the real text measurements and layout notifications.
