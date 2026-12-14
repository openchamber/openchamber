# stacked-diff-window: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { StackedDiffWindowFixture } from "./fixtures/stacked-diff-window";
```

```tsx
  ["stacked-diff-window", StackedDiffWindowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { StackedDiffWindowFixture } from "./stacked-diff-window";
```

```ts
  ["stacked-diff-window", StackedDiffWindowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/diffView/StackedDiffWindow.tsx": {
      "module": "src/ui/stacked-diff-window.tsx",
      "exports": {
        "STACKED_DIFF_WINDOW_THRESHOLD": "STACKED_DIFF_WINDOW_THRESHOLD",
        "StackedDiffWindow": "StackedDiffWindow"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| stacked-diff-window | `components/views/diffView/StackedDiffWindow.tsx` | `src/ui/stacked-diff-window.tsx` | Which rows are near the viewport (React's `IntersectionObserver` over `scrollRef`, 400 px overscan; a state's `near` list) is the lifted `nearFiles`; the React fixture reaches that state through a real `IntersectionObserver` over a same-height scroller. `scrollRef` is gone with the observer. DOM refs are `ViewRef`s (`registerPlaceholder`, `headerRef`); `retentionRef` is the same callback. React's tests: `UnifiedReviewScopeView.stepping.test.tsx` reaches the component through `ReviewScopeAccordion`, and its placeholder parts (`aria-expanded` on an offscreen row, activation toggling it, the 160 px reserved height) are mapped in `tests/ui/stacked-diff-window.test.tsx`. Not ported: the pointer-capture press (React keeps a pressed placeholder from turning live until release and swallows the click that follows; NSH's press reports once, on release, and the placeholder's `focus()` then hands the focus to the live entry as React's does), `scroll-mt-9` (no scroll margin on a view; `ViewRef.reveal` places the row), `data-stacked-diff-path` (the caller keeps its own path-to-`ViewRef` map through `registerPlaceholder`) and the `contents` wrapper's `data-stacked-diff-rows`. `[@media(hover:none)]:min-h-11` is `pointer-coarse:min-h-11`. `dir="auto"` with `text-start` is `writingDirection: "auto"` with `textAlign: "start"`. The unit draws no text of its own (file paths are data); no control is disabled; a placeholder takes Return and Space from React's native button, but focusing it makes the row live and moves the focus to the entry header, so no key reaches the button. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `nearFiles` | `useIntersectionRows(scrollRef, windowed, 400)` (`hooks/useIntersectionRows.ts`): the paths whose rows are within 400 px of the scroll viewport | no row is near, what React reports before its observer has fired |

`useLiveRowReport` (`hooks/useStackedLiveRows.ts`) is not imported: its effect (report `true` while a windowed row is live, `false` when that ends) is written with NSH's `computed` and `effect`. `keepEntry` is still set through `retentionRef` from the entry; it makes a far row live, the same look as a near or pinned row. A partially near window is those two row looks mixed, so the fixture puts the scroller over the whole window instead of scrolling it: the live rows' boxes then sit where NSH draws them.

## React tests

`UnifiedReviewScopeView.stepping.test.tsx` is the only packages/ui test that renders this component (through `ReviewScopeAccordion`). Its intent for this unit is mapped in `tests/ui/stacked-diff-window.test.tsx`: an offscreen windowed row is a button named by its path with `aria-expanded`, activation toggles that state, and an expanded row keeps its reserved height. The stepping, scrolling and review-button parts of that test belong to the accordion unit.

## Needs from other units

None.
