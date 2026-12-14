# useDiffToolbarFit

`src/ported/components/views/useDiffToolbarFit.ts` is used by `diff-view-toolbar`, `git-header`, `unified-review-scope-view`, `walkthrough-view` and `workflow-run-view`. Call the hooks through `useHook`.

The toolbar provides a `ToolbarFitTarget`. Its `measure` reads native layout and text measurements for each cumulative set of steps. The original text selector identifies which labels to measure; the adapter supplies their available width, intrinsic width, trigger width and points per rem at the current density. An unavailable measurement keeps the current fit until the next notification. `apply` updates the visible toolbar from the chosen steps, and `observe` forwards width, text and font changes from the native layout. Observations should exclude changes caused solely by applying the same steps.

The algorithm preserves the original step order, clipping threshold, density-scaled picker ceiling and overflow-only step for moving Walkthrough into the menu. The ported tests supply native measurement records for the same width and clipping cases.
