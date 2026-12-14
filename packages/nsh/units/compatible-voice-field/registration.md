# compatible-voice-field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CompatibleVoiceFieldFixture } from "./fixtures/compatible-voice-field";
  ["compatible-voice-field", CompatibleVoiceFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CompatibleVoiceFieldFixture } from "./compatible-voice-field";
  ["compatible-voice-field", CompatibleVoiceFieldFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/openchamber/CompatibleVoiceField.tsx": {
      "module": "src/ui/compatible-voice-field.tsx",
      "exports": {
        "VOICE_TEXT_INPUT_CLASS": "VOICE_TEXT_INPUT_CLASS",
        "CompatibleVoiceField": "CompatibleVoiceField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CompatibleVoiceField, VOICE_TEXT_INPUT_CLASS | `components/sections/openchamber/CompatibleVoiceField.tsx` → `src/ui/compatible-voice-field.tsx` | The host supplies the voice-list hook result. The status line is a polite live region; NSH 0.9.0 has no `status` role. A disappearing focused action returns focus to the native input or long trigger. The short select still needs a trigger ref, a standalone separator before Custom and Ctrl+N/P parity. |
```

## Lifted props

- `voiceList?: CompatibleVoiceList` and `retryVoiceList?: () => void` are `hooks/useCustomServerVoices`'s `list` and `retry`. The caller runs the hook equivalent with the configured URL, provider, `committedUrl` and `keyRevision`. It owns request timing, stale answers, key migration and approval; the field renders the current result and calls `retry()` without arguments. With no list, the field shows the saved voice in a textbox and an empty status line.
- The admitted `useConfigStore` provides the current URL, saved voice and setter. `af_sky` in the placeholder is React's example voice ID.

## Needs from other units

- `settings-section`: `SettingsStackedField` with `label`, `info`, a description element placed after children, and `testID`. With a field ID, the hint trigger and bubble need the `-info` and `-hint` IDs. `SETTINGS_SELECT_ROW_TRIGGER_CLASS` should cap the trigger at React's value-based width.
- `jev-access-note`: `SettingsInlineLink` with `onClick`, `children` and `testID` on the pressable.
- `long-voice-picker`: `LongVoicePicker` with `voices`, `value`, `onPick`, `onPickCustom` and `triggerRef` delivering a focusable native ref. With `testID`, the trigger takes that ID and the search field and rows use `-search` and `-item-<value>`; row values are `voice:<id>` and `custom`.
- `select`: the landed select lacks a standalone separator and a focusable trigger ref for a retry that produces a short list. Ctrl+N/P must move the highlight like ArrowDown/Up in the shared select; the field uses the shared keyboard handling.
- NSH 0.9.0 exposes `accessibilityLiveRegion="polite"`, but no `status` role. The field announces the same content through the live region.

## React fixture

The real field reads one fixture URL and saved voice from `useConfigStore`. Each committed row requests that URL through the real hook. The fixture answers the requests in mount order, holds the loading rows, and releases the interaction rows on focus or blur. Retry runs the real hook again with the fixture's next response. The NSH fixture supplies those results through props. Both switch to the Ukrainian catalog on the language interaction.

## Interaction contract

| Control | React behavior |
|---|---|
| Voice / Custom voice ID | Enabled textbox, LTR value. Tab focuses, typing saves the literal ID. A list arriving while focused leaves focus on the same input; passing through before the list arrives leaves the listed voice selected. |
| More information | Enabled button. Hover and keyboard-visible focus show the hint; click, Enter or Space toggles it. Escape dismisses it without changing the voice. |
| Voice, short list | Enabled combobox; click, Enter, Space and arrow keys open it. Enabled options are named by their voice IDs or Custom. ArrowDown/Up and Ctrl+N/P move the highlight; Enter chooses; Escape closes and returns focus to the trigger. Custom opens the textbox without changing the saved ID. |
| Voice, long list | Enabled button; opening focuses Search voices on desktop. Choosing an enabled option or pressing Enter on the search highlight saves that option and closes the picker. Custom remains available even without matching voices. The picker owns search navigation, Escape and the mobile sheet. |
| Retry / Send saved key | Enabled button; click, Enter and Space call retry once. When the focused action disappears, focus goes to the voice picker or, without one, the textbox. Reasons without an action have no focus stop. |

## React test coverage

The NSH behavior tests assert store values and the voice setter arguments for listed, unlisted, edited and Custom voices, including `custom` and `$custom` in both pickers. They cover the 100/101 cutoff, the first 50 long-list voices, case-insensitive search and the selected result. They check the current result during URL edits and key refresh, input focus during late arrival, each failure message, absent actions, and retry/send callback counts and resulting values.

In `VoiceSettings.test.tsx`, the assertions about request or approval payloads, keeping and rejecting in-flight answers, provider keys, dictation, endpoint fields and Preview belong to `useCustomServerVoices` or the containing page. At this seam the tests supply the current list and assert what changes on screen. The `VoiceSettings.audioFocus.test.tsx` cases exercise the page's Preview child and do not assert the voice field. `useCustomServerVoices.test.ts` tests response parsing, which also stays with the hook.
