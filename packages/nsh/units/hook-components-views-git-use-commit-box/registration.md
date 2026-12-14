# Commit box

Import `useCommitBox` and `usePerRepository` from `src/ported/components/views/git/useCommitBox.ts` in `git-view` and `mobile-changes-surface`. Host the hooks with `useHook`. Commit origins are native `ViewRef`s passed to the native celebration owner.

- The caller binds repository reads and commit creation to the current runtime. It supplies the settings-aware commit-message generator and the same publish chooser and recovery operations as React. The push failure classifier translates the runtime's result, pending, stale-runtime and binding errors into the hook's typed failure outcomes; an unavailable result has no description, and an available result may have an empty description.
- The desktop and mobile surfaces use the same repository draft snapshot store. The hook captures the active repository and staged paths at the press, sends `stageFiles: []`, and refreshes only that repository. Commit and generate busy state are scoped to the repository. A successful commit invalidates the index once.

`GitView.repositories.test.tsx` ports the hook-level tests for repository switches during commit, generation and commit-and-sync, and checks the staged-only request also covered by `MobileChangesSurface.repositories.test.tsx`. Tests for staging, selection, dialogs, and visibility of the full surfaces remain owned by those surfaces.
