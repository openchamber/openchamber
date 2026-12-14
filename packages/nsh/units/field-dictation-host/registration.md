# Field dictation host

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FieldDictationHostFixture } from "./fixtures/field-dictation-host";
  ["field-dictation-host", FieldDictationHostFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { FieldDictationHostFixture } from "./field-dictation-host";
  ["field-dictation-host", FieldDictationHostFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/dictation/FieldDictationHost.tsx": {
      "module": "src/ui/field-dictation-host.tsx",
      "exports": {
        "FieldDictationHost": "FieldDictationHost"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Field dictation host | `components/dictation/FieldDictationHost.tsx` | `src/ui/field-dictation-host.tsx`: keyed recording ownership, close-pending busy state and persistent failure content with Discard or Insert and Retry | The native host provides capture, transcription, panel and window lifecycle, and delivery. The native Toaster cannot host JSX descriptions or keep them non-dismissible, so the unit renders recovery content where the host mounts it. React's browser capture and annotation delivery tests need those integrations. |
```

## Lifted props

- `recordings` and `deliveries` provide the current snapshot of `@/lib/dictation/fieldDictation`. With no snapshot the host has no recordings or outstanding deliveries.
- `mountRecording` stands for `useFieldRecordingEngine` from `@/hooks/useFieldRecordingEngine`. The adapter attaches the engine for a recording ID, publishes the recording view and actions through `recordings`, and may return a cleanup. Each engine forwards inserts to the current callback for its own ID, so refreshing a callback does not restart the microphone. The original optional `client` is passed through unchanged. Without an adapter the unit starts no capture and can still display the supplied recovery actions.
- `onRecordingsBusyChange` stands for `useCloseWindowAfterRecordings` from `@/hooks/useFieldRecordingEngine`. It receives whether any recording or delivery still holds the window open. Without a callback the unit does not intercept a window close.

## Needs from other units

- The native Toaster in `src/ui/sonner.tsx` and `src/ui/toast.ts` needs a JSX description and a non-dismissible error with no close button or copy action to display this recovery content in the toast stack. The fixture compares the actual React toast title and description, as presented by its test host, with the native recovery content.

## Behavior coverage

The reference fixture reaches recording, recovery and a delayed delivery using the React host, real field store and dictation client with a test microphone and socket. Native tests cover action routing, cleanup, delivery holds and the lifetime of unrelated failures, including an updated insertion callback on an engine that stays mounted. Finishing on panel close or another field's start, microphone teardown, and annotation fallback or queued Attach are owned by the recording and annotation adapters and have no native end-to-end test in this unit.
