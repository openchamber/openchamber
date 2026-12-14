# walkthrough-controls: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WalkthroughControlsFixture } from "./fixtures/walkthrough-controls";
```

```tsx
  ["walkthrough-controls", WalkthroughControlsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WalkthroughControlsFixture } from "./walkthrough-controls";
```

```ts
  ["walkthrough-controls", WalkthroughControlsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/walkthrough/WalkthroughControls.tsx": {
      "module": "src/ui/walkthrough-controls.tsx",
      "exports": {
        "WalkthroughLanguagePicker": "WalkthroughLanguagePicker",
        "WalkthroughModelPicker": "WalkthroughModelPicker",
        "WalkthroughGenerateButton": "WalkthroughGenerateButton",
        "WalkthroughStepMenu": "WalkthroughStepMenu",
        "WalkthroughBanners": "WalkthroughBanners",
        "WalkthroughEmptyState": "WalkthroughEmptyState",
        "WalkthroughExportMenu": "WalkthroughExportMenu",
        "WalkthroughOptions": "WalkthroughOptions"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-left-right",
  "download",
  "file-code",
  "stop",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_download from "./download.svg";
import icon_file_code from "./file-code.svg";
import icon_stop from "./stop.svg";
```

```ts
  "arrow-left-right": icon_arrow_left_right,
  "download": icon_download,
  "file-code": icon_file_code,
  "stop": icon_stop,
```

The four SVG files under `src/ui/icons/` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| walkthrough-controls | `components/views/walkthrough/WalkthroughControls.tsx` | `src/ui/walkthrough-controls.tsx` | `review` is typed as the fields these controls read (`WalkthroughControlsReview`, a `Pick` of `WalkthroughReview`), so a caller passes `useWalkthroughReview`'s value unchanged. The export file, the save dialog and the guide link are lifted handlers (below). Tooltips over triggers sit on a wrapping view, as React's `span` wrappers do. Not ported: `positionerClassName` (the over-sheet z-index; NSH menus are native overlays), `overflow-y-auto` on menu content (NSH menus scroll themselves), the `walkthrough-header__label` CSS that hides labels in a narrow header (the header owns that), the step menu's separate position column (see Needs), `MENU_GROUP_LABEL_CLASS` on menu labels (see Needs). `dir="ltr"` on the step counter is `writingDirection: "ltr"`. |
```

## Lifted props

| Prop | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `onExport` | `WalkthroughExportMenu`, `WalkthroughOptions` | `walkthroughExportFile` + `saveFile` (`lib/walkthrough/export.ts`, `components/chat/message/parts/saveFile.ts`); a rejection that is not an `AbortError` shows React's `walkthrough.export.failed` toast | the choices are shown (as React shows them when a result exists) and do nothing |
| `onOpenGuide` | `WalkthroughEmptyState`, `WalkthroughOptions` | `openWalkthroughGuide` (`components/views/walkthrough/walkthroughAction.ts`, which opens the docs URL) | nothing |
| `regenerateBlockedText` | `WalkthroughBanners` | `useWalkthroughBlockedText(review.regenerateBlocked)` (`components/views/walkthrough/useWalkthroughBlockedText.ts`) | the banner shows with empty text |

## Needs from other units

- `dropdown-menu`: `DropdownMenuRadioItem` takes only a `label` string, so the step menu writes `"<position> <title>"` as one text where React has a muted fixed-width position and a truncated title; `DropdownMenuLabel` takes no class, so chapter and group labels use its own style instead of React's `typography-meta font-normal`, and a long chapter title is not truncated.
- `model-selector` (not written yet): used with React's props, `className` as `class`, plus `testID`.
- `button`: no `title`/tooltip prop; tooltips sit on a wrapping view.
