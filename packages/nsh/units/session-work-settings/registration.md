# session-work-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionWorkSettingsFixture } from "./fixtures/session-work-settings";
  ["session-work-settings", SessionWorkSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionWorkSettingsFixture } from "./session-work-settings";
  ["session-work-settings", SessionWorkSettingsFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/openchamber/SessionWorkSettings.tsx": {
      "module": "src/ui/session-work-settings.tsx",
      "exports": {
        "SessionWorkSettings": "SessionWorkSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionWorkSettings | `components/sections/openchamber/SessionWorkSettings.tsx` → `src/ui/session-work-settings.tsx` | Work preferences use the shared UI store unless controlled. The display, runtime, Jev and auto-close inputs are listed in registration.md. Ctrl+N/P navigation belongs to the shared Select. |
```

## Lifted props

- `vscodeRuntime?: boolean`: `lib/desktop` `isVSCodeRuntime()`. Absent: false, so "Show chats" shows.
- `jevAvailable?: boolean`: `stores/useRoutingStore` `selectSafetyNetAvailable`. Absent: false. `jevAccessNoteProps` forwards the access note's own lifted values and setup action to the child unit. With no routing data the note renders nothing.
- `showChatsSection?`, `setShowChatsSection?`, `showSubagentSessions?`, `setShowSubagentSessions?`: `stores/useSessionDisplayStore`. Both checkboxes default to checked, as in that store. A change calls the supplied setter and saves the desktop setting.
- `autoDoneDayOptions?: readonly number[]` and `resetAutoDoneCooldown?: () => void`: `sync/session-work-auto-done` (`SESSION_WORK_AUTO_DONE_DAY_OPTIONS`, `resetSessionWorkAutoDoneCooldown`). Without a supplied list, use the React defaults (Off, 3, 7, 14, 30 days). The saved positive value joins the list if absent. A positive choice calls the supplied cooldown reset before setting days; Off only sets days.
- `preferences?` is an optional controlled view of the admitted `useUIStore` slice and its three setters. With no override, it reads and writes the actual store.

## Needs from other units

- `settings-section` is not present on this base. It owns the row layout and its two focus stops (the toggle row and the checkbox), the separate footer, and the hint button via `settings-info-hint`. It must forward each row's `testID` and derive `-checkbox`, `-info` and `-info-content` for those parts.
- `jev-access-note` is not present on this base. Its inputs for these cases are `available`, `enterpriseMode` and `onOpenClassificationProviders`. It needs `testID` on the note and a `-action` suffix on the setup button. No source name is needed here: the note is only mounted when Jev is unavailable.
- `select` owns the open list and keyboard highlight. Its current interface does not provide Ctrl+N/P navigation or a way to move the native highlight from this caller. React maps those chords to ArrowDown/ArrowUp while the popup is open. The unit exercises the shared arrow-key path; the chord cases wait on Select.

## Fixture and behavior coverage

React reads global stores, so the fixtures render one configuration at a time. Select it with `#<state id>` in the React fixture and `host.params.state` in NSH. Both default to `session-work-settings-base`, the state in `react.light.layout.json` and `react.dark.layout.json`. The React fixture seeds the UI, routing, locale and display stores before mounting the real section. The NSH fixture supplies values and setter probes through props.

| Control | React contract |
| --- | --- |
| Checkbox row | Button, named by its contents, with `aria-pressed`. A press, Enter or Space toggles it. Tab visits the row then the nested checkbox. The disabled row skips Tab and ignores activation. |
| Checkbox | Checkbox named by its setting label, with the saved checked state. A press or Space toggles it once. Enter does not toggle it. Disabled checkboxes skip Tab and ignore activation. |
| Info button | Button named "More information". It still takes focus beside a disabled setting. Hover and keyboard focus show the tooltip. Press toggles the tooltip; Escape and pressing outside dismiss it. This does not change the setting. |
| Jev setup | Button named "Set up access". It follows the done-hint row in Tab order. A press, Enter or Space opens classification providers without toggling the hint. There is no button in enterprise mode or when routing is unavailable. |
| Auto-close | Combobox named "Auto-close inactive work". It shows the saved value, even when disabled. Press, Space, Enter or an arrow key opens it. Options use their visible labels and expose the selected state. Arrow keys, Home/End and Ctrl+N/P move the highlight while open. Enter or Space chooses; Escape dismisses and returns focus to the trigger. A disabled trigger skips Tab and does not open. |

`doneHintSwitch.test.ts` maps to the saved-hint-off cases (with no Jev and with work off), the two disabled unchecked cases, and re-enabling the hint when both prerequisites hold. These assert the rendered checked/disabled values, the access note and the Boolean setter arguments. The auto-close cases check both numeric setter arguments and cooldown calls.
