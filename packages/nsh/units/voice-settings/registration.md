# voice-settings registration

### packages/nsh/harness/Harness.tsx

```ts
import { VoiceSettingsFixture } from "./fixtures/voice-settings";
  ["voice-settings", VoiceSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { VoiceSettingsFixture } from "./voice-settings";
  ["voice-settings", VoiceSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/VoiceSettings.tsx": {
      "module": "src/ui/voice-settings.tsx",
      "exports": {
        "VoiceSettings": "VoiceSettings"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "apple",
  "download",
  "stop",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_apple from "./apple.svg";
import icon_download from "./download.svg";
import icon_stop from "./stop.svg";
  "apple": icon_apple,
  "download": icon_download,
  "stop": icon_stop,
```

### packages/nsh/DOCUMENTATION.md

```md
| voice-settings | `components/sections/openchamber/VoiceSettings.tsx` | `src/ui/voice-settings.tsx` | Speech recognition and playback settings, including local model cards and model download status, provider-dependent fields, preview, and desktop sliders or mobile steppers. The host supplies voice catalogs, capabilities, and preview results and owns requests, approval, polling, and playback focus. The React settings page continues using its existing services. |
```

## Lifted props

- `isMobile`: the `isMobile` result of `useDeviceInfo`; absent, desktop sliders.
- `sttModels`, `localTtsModels`: the current results of `/api/dictation/status` and pending model operation from `LocalModelPicker` and `useLocalTtsModels`. The model owner keeps the last good result, polls while a download is running, and handles requests. Absent, dictation shows the catalog and no model state; playback shows the built-in Kokoro voices only.
- `sayStatus`, `openAiStatus`: the parsed results of `/api/tts/say/status` and `/api/tts/status`. Absent, macOS voices are unavailable, OpenAI relies on the stored key state, and no policy notice is shown. Server policy continues to enforce provider availability.
- `browserVoices`: the current names and languages from `browserVoiceService.waitForVoices` and `voiceschanged`. Absent, there is no browser voice picker.
- `preview`: the audio owner reports which provider is playing and the local TTS error. `play` receives the same text, provider and synthesis parameters as the React calls. The owner implements audio focus, stoppable fetch/play and cleanup; it must stop this preview only. Absent, the initial Play state is drawn.
- `voiceList`, `retryVoiceList`, `onVoiceKeySaved` and `onCompatibleAddressCommitted`: the compatible voice result and actions owned by `useCustomServerVoices`. A result for an address other than the current committed address is hidden. Absent, the field is editable with no listed choices.
- `compatibleKeySupport`, `sttKeySupport`, `onSttAddressCommitted`: pass through the results and actions owned by `useKeyProviders`. The host owns runtime resets, stale-response handling and approvals. Absent, there is no discovered key list.
- `approveSpeechServer`: the existing key approval operation. The button calls it only for the committed nonempty address and reloads voices when approval changed. The host must use the same approval and policy rules as React.

## Needs from other units

- `settings-section`: sections, stacked fields, checkbox and field rows, chip group, and shared layout classes. Settings search anchors keep React's `settingsItem` IDs.
- `transcription-prompt-field`, `transcript-correction-row`, `compatible-voice-field`, `key-provider-field`, and `voice-api-key-field`: existing controls own their focus and keyboard paths, key edits, and retries. The latter three own the corresponding controls tested via `VoiceSettings.test.tsx` in React.
- Preview runtime: the regression cases in `VoiceSettings.audioFocus.test.tsx` for denied or transient focus and late success/failure belong to the playback owner. The page tests assert the preview request payload and routing of Stop; they do not exercise actual audio playback.

## Controls and fixture states

- The state selector is `?state=<state ID>` or `#<state ID>` in the React fixture, and `host.params.state` in the NSH fixture. This gives each state its own store and prevents mounted provider settings from changing one another.
- Address inputs keep focus while typing and commit on Enter or blur. The clear button empties and commits immediately. Endpoint inputs are LTR. Read-aloud and dictation URLs commit separately.
- Provider chips and checkboxes use the shared controls' keyboard activation and visible focus. An STT model card activates on Enter or Space. Model download buttons and Preview use the existing accessible action labels; busy download controls and missing-address Preview are disabled.
- Select inherits the voice value picker's normal arrow, selection, and dismissal keys. The available model list opens from its named disclosure and filters in place. Desktop sliders take arrow keys; the mobile controls increment or decrement with the configured step.
