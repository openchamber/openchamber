# review-scope-accordion registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReviewScopeAccordionFixture } from "./fixtures/review-scope-accordion";
  ["review-scope-accordion", ReviewScopeAccordionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReviewScopeAccordionFixture } from "./review-scope-accordion";
  ["review-scope-accordion", ReviewScopeAccordionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/ReviewScopeAccordion.tsx": {
      "module": "src/ui/review-scope-accordion.tsx",
      "exports": {
        "ReviewScopeAccordion": "ReviewScopeAccordion"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Review scope accordion | `views/git/ReviewScopeAccordion.tsx` | `src/ui/review-scope-accordion.tsx`: the review file list with a reading anchor below 1000 files and viewport windowing at or above 1000 | The screen supplies native viewport observation and the reading anchor. Changing the scope key releases the old row registrations. |
```

## Lifted props

- `attachReadingAnchor?: (scroller) => cleanup` stands for `useReadingAnchor(scroller)` (`hooks/useReadingAnchor.ts`, a DOM effect that keeps the reading position while content above changes). Absent: none.
- `nearFiles` is the result of the window's intersection tracking, with `onScroll` available to the host alongside `registerSectionRef`. The React observer expands around the viewport by 400px. Without a result, only pinned, retained or focused files mount in a windowed list.

## Needs from other units

- `stacked-diff-window`: `StackedDiffWindow`, `STACKED_DIFF_WINDOW_THRESHOLD` and `StackedEntryHandles`, with `nearFiles` and `registerPlaceholder(path, ViewRef | null)`.
- `diff-data`: `isFindRevealFor`.
- `scrollable-overlay`: its scroll primitive still needs the equivalent of React's `preventOverscroll`; the raw native `Scroll` supports `bounces={false}`.

## Keyboard and accessibility

Live entries expose their headers through `renderEntry`; the stacked window owns its placeholder buttons and focus transfer. The shared fixtures give rendered headers the file path as the button name and the actual expanded state. Enter and Space pass the matching file path and next expanded state to the owner. The windowed fixture keeps the exact 1000-file threshold and a long RTL directory pinned by a nested find key, independent of viewport proximity.
