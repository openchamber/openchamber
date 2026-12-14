## `packages/nsh/harness/Harness.tsx`

```tsx
import { VoiceApiKeyFieldFixture } from "./fixtures/voice-api-key-field";
  ["voice-api-key-field", VoiceApiKeyFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { VoiceApiKeyFieldFixture } from "./voice-api-key-field";
  ["voice-api-key-field", VoiceApiKeyFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/VoiceApiKeyField.tsx": {
      "module": "src/ui/voice-api-key-field.tsx",
      "exports": {
        "VoiceApiKeyField": "VoiceApiKeyField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Voice API key field | `packages/ui/src/components/sections/openchamber/VoiceApiKeyField.tsx` | `src/ui/voice-api-key-field.tsx`: masked editing, blur to save, removal and save feedback through the shared configuration store | Native password editing replaces the browser's password control. The remove button has no HTML form type in NSH. The parent Settings page owns voice-list refresh and server approval. |
```

## Lifted props

None. `@/stores/useConfigStore` is already admitted and supplies both the saved-key flag and the save action.

## Needs from other units

- `settings-section`: `SETTINGS_CONTROL_CLUSTER_CLASS`
- `compatible-voice-field`: `VOICE_TEXT_INPUT_CLASS`

## Behavior coverage

`VoiceSettings.test.tsx` covers empty Enter, save, retry, server targeting, and removal through the settings page. The field tests check these at the store boundary by requiring the exact key kind, trimmed value or null, and optional speech server before counting the call. They also verify that `onSaved` can trigger the parent refresh once. URL normalization, legacy key migration, server approval and the actual voice-list refresh stay with the shared store and settings page.

The fixture starts with empty and saved keys, including narrow and Arabic RTL frames. `interactions.json` drives focused, draft, pending save, pending removal, failed save or removal, and completed save or removal states through the real controls.
