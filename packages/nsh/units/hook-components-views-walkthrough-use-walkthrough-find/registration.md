# useWalkthroughFind for NSH

`packages/ui/src/components/views/walkthrough/useWalkthroughFind.ts` is not ported yet, because everything it needs is outside what an NSH module may import today. The hook itself reads no DOM: its only DOM link is `rootRef`, which it passes to `useDiffFindSurface`.

## What it needs

| Dependency | State in NSH | What it takes |
|---|---|---|
| `components/views/diffFind/useDiffFindSurface.ts` | hand work, taken by another writer (`src/ported/components/views/diffFind/useDiffFindSurface.ts`) | import that port; `rootRef` becomes whatever root that port takes (a view ref, or none) |
| `components/views/diffFind/useDiffFind.ts` | not admitted in `shared-modules.json`; no DOM (React state, a debounce, `lib/diff/diffFind` over Pierre's `FileDiffMetadata`) | admission through `tools/shared-ts/admit.ts`, or running it under `useHook` once admitted |
| `components/views/walkthrough/walkthroughFind.ts` | not admitted; pure (`enumerateFindRuns`, `buildFindSources` over `lib/walkthrough/model` and `lib/diff/patchFileDiff`) | admission, with its test `walkthroughFind.test.ts` |

With those three in place, the port is this file unchanged except for two lines: the `useDiffFindSurface` import pointing to the NSH port, and the `rootRef` type that port declares. `reveal`, `revealRequest` and the stop selection are plain state and callbacks the hooks layer runs as React does.

Writing it now would mean either importing modules NSH may not import (the shared-modules check rejects that) or copying `useDiffFind` and `walkthroughFind`, which the porting rules forbid.

## Lifted props

None; nothing is ported.

## Tests

packages/ui has no test of this hook; `walkthroughFind.test.ts` covers its pure helpers and comes with their admission.

## Importers

- `walkthrough-view` (`components/views/walkthrough/WalkthroughView.tsx`)
- `walkthrough-stream` (`components/views/walkthrough/WalkthroughStream.tsx`)
