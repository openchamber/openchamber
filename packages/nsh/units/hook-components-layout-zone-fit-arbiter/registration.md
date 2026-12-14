# ZoneFitArbiter for NSH

`packages/ui/src/components/layout/ZoneFitArbiter.tsx` is not ported yet. It renders nothing; it runs `watchZoneFit` (`components/layout/zoneFitWatch.ts`) for the effective directory, which folds the sidebar or displaces a context zone when the workspace row is too narrow. Its only DOM read is the row's width: `document.querySelector('[data-workspace-row]').clientWidth`.

## What it needs

| Dependency | State in NSH | What it takes |
|---|---|---|
| `components/layout/zoneFitWatch.ts` | not admitted in `shared-modules.json`. It reads no DOM: it subscribes to `useUIStore` and plans with `lib/workspace/zoneFit` and `lib/workspace/zones`, both admitted; its test `zoneFitWatch.test.ts` already runs as a test of `lib/workspace/zones` | admission through `tools/shared-ts/admit.ts` |
| `hooks/useEffectiveDirectory.ts` | not admitted | admission, or the directory as a prop from the layout that already knows it |

With those, the port is a component of a few lines: `ZoneFitArbiter({ directory, readRowWidth })`, where `readRowWidth` returns the workspace row's width that the layout keeps from the row view's `onLayout` (replacing the `[data-workspace-row]` query), and an `effect` that calls `watchZoneFit({ directoryKey: normalizeContextPanelDirectoryKey(directory), folded, readRowWidth })` and returns its cleanup. Writing it now would mean copying `zoneFitWatch` (forbidden) or importing a module NSH may not import.

## Lifted props (for the port)

- `readRowWidth: () => number | undefined` for the `[data-workspace-row]` element's `clientWidth`.
- `directory: string | null` for `useEffectiveDirectory()`, until that hook is admitted.

## Tests

`zoneFitWatch.test.ts` covers the watcher. The arbiter itself has no test.

## Importers

- `main-layout` (`components/layout/MainLayout.tsx`)
