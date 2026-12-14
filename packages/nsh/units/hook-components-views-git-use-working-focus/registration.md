# useWorkingFocus for NSH

Port of `packages/ui/src/components/views/git/useWorkingFocus.ts` to `src/ported/components/views/git/useWorkingFocus.ts`. The export keeps its name and options, and it runs under `useHook` (`src/state/hooks`). The entry matching (`requestedEntry`), the handled-request latch, the wait for the next status read, and `registerRefIn` are React's code.

## What was replaced

| React | NSH |
|---|---|
| `useScrollToSection()` inside the hook (`HTMLElement` refs, `getComputedStyle`, `scrollTop`, `requestAnimationFrame`, held-scroller listeners) | The `sectionScroller` option: `{ registerSectionRef, scrollTo, cancel }`, the return value of the NSH port of `useScrollToSection` (another work item, `src/ported/components/views/git/useScrollToSection.ts`). The caller calls that hook and passes its result. Without it, focusing still opens and selects the entry but does not scroll, and `cancel` does nothing. |
| `registerSectionRef(path, node: HTMLElement \| null)` | Generic node type `TNode`, `ViewRef` by default: whatever the scroller's `registerSectionRef` takes. |
| `useGitStore((state) => state.directories.get(awaited)?.lastStatusFetch ?? 0)` | The `lastStatusFetch(directory)` option. `stores/useGitStore.ts` is not in `shared-modules.json`. The caller passes a reader over the store through NSH's binding (`snapshot`/`select` of `useGitStore`), so a read inside `useHook`'s render tracks the store. Without it the time stays 0, as with a store that has not read the directory: a request for a file not listed asks for its repository and then waits. |

## Not ported

Nothing else. The hook reads no DOM itself; the DOM work lives in `useScrollToSection`.

## Who should import it

- `components/views/git/UnifiedWorkingChangesBody.tsx` is its only importer in packages/ui. It is not in the unit map yet; its NSH port should call the ported `useScrollToSection`, pass the result as `sectionScroller`, and pass a `lastStatusFetch` reader over `useGitStore`.

## Tests

packages/ui has no test of this hook. `tests/ported/components/views/git/useWorkingFocus.test.ts` hosts it on the hooks layer and covers: a listed file revealed, expanded, selected and scrolled to exactly once; the requested section winning when a file is in both; nested repositories and a listed folder covering a file inside it; a missing file asking for its repository once, then expiring only after the next status read; a missing file waiting without a status reader; `registerRefIn` keeping one register per section with React's keys; and `revealEntry` and `cancel`.
