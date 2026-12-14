# inline-comment-input registration

## packages/nsh/harness/Harness.tsx

```
import { InlineCommentInputFixture } from "./fixtures/inline-comment-input";
  ["inline-comment-input", InlineCommentInputFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { InlineCommentInputFixture } from "./inline-comment-input";
  ["inline-comment-input", InlineCommentInputFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "attachment-2",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_attachment_2 from "./attachment-2.svg";
  "attachment-2": icon_attachment_2,
```

## packages/nsh/ui-units.json

```json
    "components/comments/InlineCommentInput.tsx": {
      "module": "src/ui/inline-comment-input.tsx",
      "exports": {
        "InlineCommentInput": "InlineCommentInput"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Inline comment input | `comments/InlineCommentInput.tsx` | `src/ui/inline-comment-input.tsx` on the ported textarea, button, spinner, tooltip and `guest-rail-icon`: band, plain and floating looks; file and line / range / whole-file context; the field grows to 120 pt; Attach (or a save label) with the range ordered and kept, Return saves and Escape cancels while the field has focus, the cancel button only with text, Add to review, Suggest change, guest line actions | The field picker (snippet and mention autocomplete in the field, `useCommentFieldPicker`) and image paste (`useCommentImagePaste`) are not ported: both need the textarea's caret and clipboard events, which NSH's multiline field does not give the unit. Suggest change appends the block at the end of the text (no caret). The Enter shortcut label is the constant `formatShortcutForDisplay('enter')` gives ("Enter"). `oc-inline-comment-band`, `oc-raised oc-field` and `oc-glass-*` are drawn as their tokens (`bg-interactive-selection`, `bg-surface-elevated`, `bg-oc-glass-popover`). The editor-width CSS variable cap and `enterKeyHint` have no NSH counterpart |
```

## Lifted props

- `isMobile?: boolean` — `useDeviceInfo` (`lib/device`, not admitted). Absent: desktop.
- `enterSubmits?: boolean` — `useCommentEnterSubmit` (stores, `lib/hardwareKeyboard`). Absent: Return saves, as on desktop.
- `lineActions?: readonly GuestActionEntry[]` — `guestActionsWhere(useGuestActions(), 'diff')` (`hooks/useGuestSurfaces`, `lib/guests/actions`). Absent: none.
- `runGuestAction?: (entry, request) => void` — `lib/guests/run-action`. Absent: nothing runs.
- `resolveEffectiveDirectory?: () => string | null` — `hooks/useEffectiveDirectory`. Absent: null.
- `attachCitedImages?: (text) => void` — `useCommentImagePaste().attachCitedImages`. Absent: nothing.

## Needs from other units

- `textarea` (`src/ui/textarea.tsx`): the caret position and a paste event, for the field picker and image paste; an `autoFocus` (or a focus ref), for React's focus on mount with the caret at the end. Until then the field takes focus on the first press or type.
- `guest-rail-icon` (not written yet): `GuestIcon` (`icon`, `iconSrc`, `class`).

## Fixture states not drawn

- Phone layout (`isMobile`): React reads `useDeviceInfo()`, one value for the whole page from the window width and the pointer, so a React fixture page cannot draw a phone frame beside desktop frames. The NSH branches (context above the field, the short placeholder, the text Suggest button, the icon-only Attach) stay without a fixture state until the reference page can be opened as a phone.
- Guest line actions: React takes them from `useGuestActions()` (guest registry, runtime asset resolver), which the React fixture cannot seed without the guest runtime; the NSH `lineActions` branch has no fixture state.

The field's test id in both fixtures is `<state>-text-field`, the id the ported `Textarea` gives its input.
