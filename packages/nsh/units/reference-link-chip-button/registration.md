# Reference link chip button

## Lifted props

- `effectiveDirectory` is the current value of `@/hooks/useEffectiveDirectory`. It defaults to `undefined`.
- `openTrackerItem` is the action returned by `@/components/sourceBoard/openTrackerItem`. It receives the URL, effective directory and modifier flags. With no action supplied, the chip opens HTTP(S) references in the browser. App-link confirmation and routing to trackers or guest panels belong to the supplied action.

## Native differences

- Native presses target the chip directly and have no browser form default to cancel.
- The browser's `title` tooltip does not appear in the React layout tree. NSH shows the title in its desktop hover tooltip. The hover interaction captures the chip; the headless test also waits for the full tooltip text.
- The dimensions use the desktop Markdown font, which is 14 px before the chip's scaling. Icons defined only in React's wider sprite are omitted until registered in NSH; all `referenceLinkChip` outputs are covered.
- `ReferenceLinkChipButton.tsx` has no colocated React test. Reference parsing and tracker routing are the contracts of their respective modules.

## packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceLinkChipButtonFixture } from "./fixtures/reference-link-chip-button";
  ["reference-link-chip-button", ReferenceLinkChipButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ReferenceLinkChipButtonFixture } from "./reference-link-chip-button";
  ["reference-link-chip-button", ReferenceLinkChipButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ReferenceLinkChipButton.tsx": {
      "module": "src/ui/reference-link-chip-button.tsx",
      "exports": {
        "ReferenceLinkChipButton": "ReferenceLinkChipButton"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "linear",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
  "linear": icon_linear,
  "record-circle": icon_record_circle,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Reference link chip button | `packages/ui/src/components/chat/message/parts/ReferenceLinkChipButton.tsx` | `src/ui/reference-link-chip-button.tsx`: inline tracker, issue and change request chips | Tracker navigation and effective directory are supplied by the caller. The browser's native `title` bubble is outside the page tree; NSH shows the full title using its desktop hover tooltip. All icons emitted by `referenceLinkChip` are registered. |
```
