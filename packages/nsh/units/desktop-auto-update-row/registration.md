## `packages/nsh/harness/Harness.tsx`

```tsx
import { DesktopAutoUpdateRowFixture } from "./fixtures/desktop-auto-update-row";
  ["desktop-auto-update-row", DesktopAutoUpdateRowFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { DesktopAutoUpdateRowFixture } from "./desktop-auto-update-row";
  ["desktop-auto-update-row", DesktopAutoUpdateRowFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/DesktopAutoUpdateRow.tsx": {
      "module": "src/ui/desktop-auto-update-row.tsx",
      "exports": {
        "DesktopAutoUpdateRow": "DesktopAutoUpdateRow"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Desktop auto-update row | `sections/openchamber/DesktopAutoUpdateRow.tsx` | `src/ui/desktop-auto-update-row.tsx` | The host supplies the preference and its save action. The Electron bridge and settings hook stay in React. |
```

## Lifted props

Both props come from `hooks/useDesktopAutoUpdateSetting.ts`, which reads and writes through `lib/desktop-auto-update.ts`.

- `autoUpdate?: boolean | null` is the hook's current preference. `null` or an omitted value hides the row while the preference is unknown or unsupported.
- `update?: (next: boolean) => Promise<boolean>` is the hook's save action. The owner reflects the optimistic value and restores the previous value on failure. The row shows the localized error when the save fails or the action is absent. It calls `onEnabled` only after a successful enable.

## Needs from other units

- `settings-section` supplies `SettingsFieldRow`. The row uses its label and description slots with text nodes, `alignEnd={false}`, and `controlClassName`. The field row owns slot typography, wrapping and the wide settings container layout.
