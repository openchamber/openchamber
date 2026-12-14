## packages/nsh/harness/Harness.tsx

```tsx
import { TranscriptionPromptFieldFixture, TranscriptionPromptFieldRtlFixture } from "./fixtures/transcription-prompt-field";
  ["transcription-prompt-field", TranscriptionPromptFieldFixture],
  ["transcription-prompt-field-rtl", TranscriptionPromptFieldRtlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { TranscriptionPromptFieldFixture, TranscriptionPromptFieldRtlFixture } from "./transcription-prompt-field";
  ["transcription-prompt-field", TranscriptionPromptFieldFixture],
  ["transcription-prompt-field-rtl", TranscriptionPromptFieldRtlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/TranscriptionPromptField.tsx": {
      "module": "src/ui/transcription-prompt-field.tsx",
      "exports": {
        "TranscriptionPromptField": "TranscriptionPromptField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Transcription prompt field | `components/sections/openchamber/TranscriptionPromptField.tsx` | `src/ui/transcription-prompt-field.tsx`: localized stacked field and editable, resizable prompt | The runtime supplies the selected prompt and store setter. The shared native textarea has no inline emoji picker or native UTF-16 limit. The enclosing voice page owns provider visibility and search availability. |
```

## Lifted props

- `sttPrompt` receives `selectTranscriptionPrompt`'s current result from `@/stores/useTranscriptionPromptStore`. It starts empty and remains editable when no store supplies a value.
- `onSttPromptChange(prompt)` forwards edits to `setTranscriptionPrompt` in that store. The field writes the same value through the admitted `@/lib/persistence` module.

## Needs from other units

- `settings-section`: `SettingsStackedField` takes `testID` and passes `${testID}-info` to the hint button and `${testID}-info-tooltip` to the open hint. The hint opens on hover, keyboard focus or activation, toggles on click, and dismisses on Escape or an outside press.
- `textarea`: the native editor needs a UTF-16 character limit applied to edits before insertion to match HTML `maxLength`, including caret/undo behavior when a paste is clipped or an edit is rejected. This field caps the value it accepts and persists at 4096 UTF-16 units. An oversized edit whose insertion boundary cannot be inferred leaves the saved prompt intact. The shared textarea also owns the unported inline emoji picker and wrapper-to-input click focus.

## Reference fixtures

Capture both `transcription-prompt-field` and `transcription-prompt-field-rtl` in light and dark. The empty and narrow fields in the first fixture share the prompt, as in React. The second fixture seeds the same store with a multiline prompt and loads the Arabic catalog. The two entries let each fixture mount the real field with its initial runtime value.

The React fixture tags the open portal with the ID of the expanded hint. Open, focused, edited and dismissed states are reached by `interactions.json`. The resize gesture is exercised in the behavior test; the interaction format has no drag step.

The Voice Settings test for the saved prompt is covered by the seeded value and the `voice.stt-prompt` anchor. Provider gating and search filtering are owned by Voice Settings. There are no tests beside the standalone React field.
