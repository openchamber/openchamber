## `packages/nsh/harness/Harness.tsx`

```tsx
import { InlineDictationButtonFixture, InlineDictationRtlFixture, InlineDictationSettingsOffFixture, InlineDictationUnsupportedFixture } from "./fixtures/inline-dictation-button";

  ["inline-dictation-button", InlineDictationButtonFixture],
  ["inline-dictation-button-rtl", InlineDictationRtlFixture],
  ["inline-dictation-button-settings-off", InlineDictationSettingsOffFixture],
  ["inline-dictation-button-unsupported", InlineDictationUnsupportedFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { InlineDictationButtonFixture, InlineDictationRtlFixture, InlineDictationSettingsOffFixture, InlineDictationUnsupportedFixture } from "./inline-dictation-button";

  ["inline-dictation-button", InlineDictationButtonFixture],
  ["inline-dictation-button-rtl", InlineDictationRtlFixture],
  ["inline-dictation-button-settings-off", InlineDictationSettingsOffFixture],
  ["inline-dictation-button-unsupported", InlineDictationUnsupportedFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/dictation/InlineDictationButton.tsx": {
      "module": "src/ui/inline-dictation-button.tsx",
      "exports": {
        "InlineDictationButton": "InlineDictationButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Inline dictation button | `dictation/InlineDictationButton.tsx` | `src/ui/inline-dictation-button.tsx`: microphone trigger, tooltip, and handoff to `DictationStatusControls` | The host supplies capture support, recording state and actions. The browser audio and runtime checks do not run in NSH. The React button's `type="button"` needs no equivalent because NSH has no form submission. No colocated React tests. |
```

## Lifted props

- `supported`: the combined result `!isVSCodeRuntime() && isDictationCaptureSupported()` from `lib/desktop.ts` and `lib/dictation/use-dictation-audio-source.ts`. When a host does not pass it, NSH reads the same condition from `src/lib/dictation/capture-support.ts`: the browser's `navigator.mediaDevices.getUserMedia` and `AudioContext` on the web, neither on native hosts. Missing support hides the unit, even during a recording.
- `recording`: the result of `useFieldRecording(fieldKey)` from `lib/dictation/fieldDictation.ts`, projected to its `view` and the resolved `DictationStatusActions` used by the status controls. The host supplies the field-scoped finish and cancel actions along with the recording's retry, discard, partial insertion and level subscription. Absent, the button follows the app's own recording of its field (`src/lib/dictation/field-recording.tsx`). A present idle recording still keeps the microphone visible when the setting is off, as in React.
- `startFieldDictation`: the command from `lib/dictation/fieldDictation.ts`. It receives the original field key, panel key, transcript callback and optional failure-toast choice. Absent, the button starts the app's own field recording.

`useConfigStore` is already admitted. The microphone SVG and tooltip tokens are already registered.

## Needs from other units

`dictation-status-controls` must export `DictationStatusControls` with `view`, `actions`, `buttonClassName` and `iconClassName`. It owns the status controls' labels, focus, keyboard behavior, tooltip gestures and presentation. This unit's behavior test exercises its actions through their accessible names.

## Fixture scenarios

The main fixture shows the matrix with capture supported and dictation enabled. The `-settings-off`, `-unsupported` and `-rtl` aliases set app-wide conditions before the component mounts. The reference uses React's actual field recording store and controls; the fixture supplies the capture actions. `state` selects an individual row; the reference also accepts its id as a URL hash. The long translated download label is in `-rtl`. The open and dismissed start tooltip are reached by `interactions.json`; long press uses the headless touch API because the shared interaction format has no hold step.
