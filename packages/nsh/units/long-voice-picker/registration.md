# long-voice-picker registration

### packages/nsh/harness/Harness.tsx

```tsx
import { LongVoicePickerFixture } from "./fixtures/long-voice-picker";
  ["long-voice-picker", LongVoicePickerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { LongVoicePickerFixture } from "./long-voice-picker";
  ["long-voice-picker", LongVoicePickerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/LongVoicePicker.tsx": {
      "module": "src/ui/long-voice-picker.tsx",
      "exports": {
        "LongVoicePicker": "LongVoicePicker"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Long voice picker | `sections/openchamber/LongVoicePicker.tsx` | `src/ui/long-voice-picker.tsx`: the settings trigger with the voice or Custom…, a dropdown with the search, every voice (`voice:<id>` items, the chosen one checked), No matching voices, and the custom row under a separator; picking closes and clears the search; with `isMobile` the trigger opens a `MobileOverlayPanel` with `MobileSheetSearch`, rows and the custom row as footer | `useGrowingList`'s 50-row steps (the native command list virtualizes); the custom row sits under the `Command` instead of inside its list, so the arrows do not reach it (the landed `Command` takes items, not composed groups); `triggerRef` gets the trigger's `ViewRef`; `max-h-[min(var(--available-height),24rem)]` is `max-h-96` and `w-[var(--anchor-width)]` is left to `min-w-64`; the mobile state is not in the fixture, as the React page cannot be made to report a phone |
```

## Lifted props

- `isMobile?: boolean` stands for `useDeviceInfo().isMobile` of `lib/device.ts`. Absent: the desktop dropdown.

## Needs from other units

- `command`: composable groups and items (`CommandGroup`, `CommandItem`, `CommandSeparator`, `CommandList` children) or a footer slot inside the list, so the custom row is in the keyboard's reach and sticks to the list's bottom as React's does.
- `mobile-sheet-list`: `MobileSheetRow` children (React passes `<span dir="ltr">{id}</span>`); the row takes only `label`, so a voice id in a right-to-left interface is not isolated left to right.
- `settings-section` (W5): `SETTINGS_SELECT_ROW_TRIGGER_CLASS` (`w-fit max-w-[28ch]`), imported from `./settings-section`.
