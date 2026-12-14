# File save status registration

### packages/nsh/harness/Harness.tsx

```tsx
import { FileSaveStatusFixture } from "./fixtures/render-file-save-status";
  ["render-file-save-status", FileSaveStatusFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { FileSaveStatusFixture } from "./render-file-save-status";
  ["render-file-save-status", FileSaveStatusFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileSaveStatus.tsx": {
      "module": "src/ui/render-file-save-status.tsx",
      "exports": { "renderFileSaveStatus": "renderFileSaveStatus" },
      "hand": true
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "save-3",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_save_3 from "./save-3.svg";
  "save-3": icon_save_3,
```

### packages/nsh/DOCUMENTATION.md

```md
| render-file-save-status | `components/views/files/view/renderFileSaveStatus.tsx` | `src/ui/render-file-save-status.tsx` | The helper accepts the same computed inputs as React and returns the save control or status. Canvas/diagram preview actions take precedence over text saving. A disabled editing surface does not mount a text save control. The toolbar component owns the tooltip, native button semantics and focus. |
```

## Lifted props

None beyond the existing React data and callbacks. `t` accepts React's translator and defaults to NSH's translator. `testID` supplies the toolbar action ID where the caller has a stable ID.

## Controls

- Canvas preview, diagram preview, and dirty text each show a named button with Tab focus and Enter/Space activation. A click, tap, or keyboard activation calls the corresponding save callback. Preview's saved check changes the glyph and leaves the action enabled.
- Pointer hover shows the button label, including the caller's formatted text-save shortcut. Saving and saved text are not focus targets. Read-only and clean idle states provide no control.
- The React helper has no direct test files. The NSH tests compare nonempty geometry in both themes and verify the action routed by each status.
