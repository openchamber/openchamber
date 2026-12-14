## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileReviewedButtonFixture } from "./fixtures/file-reviewed-button";
  ["file-reviewed-button", FileReviewedButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileReviewedButtonFixture } from "./file-reviewed-button";
  ["file-reviewed-button", FileReviewedButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/FileReviewedButton.tsx": {
      "module": "src/ui/file-reviewed-button.tsx",
      "exports": {
        "FileReviewedButton": "FileReviewedButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "checkbox-blank-circle",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
  "checkbox-blank-circle": icon_checkbox_blank_circle,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File reviewed button | `views/FileReviewedButton.tsx` | `src/ui/file-reviewed-button.tsx`: controlled review toggle, compact and responsive captions, translated hints and optional shortcut | The row hint uses a native tooltip anchored to the button instead of a DOM-delegated `data-row-tooltip`. NSH's shared button handles keyboard activation and does not expose DOM key propagation. |
```

## Lifted props

None.

## Needs from other units

- `button` does not expose `onKeyDown`. Native button activation handles Enter and Space, but the port cannot call React's `stopPropagation()` for those key events.
- `row-tooltip` supplies anchored tooltips. It has no list-level delegation for the row label, so this port anchors the label directly and omits the shortcut in row mode.
- `tooltip` owns touch long-press behavior and follows the host's touch mode. React starts the long-press timer from individual touch or pen events.
