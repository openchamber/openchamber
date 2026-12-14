## packages/nsh/harness/Harness.tsx

```tsx
import { AttachmentPickerInputFixture } from "./fixtures/composer-attachment-picker-input";
  ["composer-attachment-picker-input", AttachmentPickerInputFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AttachmentPickerInputFixture } from "./composer-attachment-picker-input";
  ["composer-attachment-picker-input", AttachmentPickerInputFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/input/ComposerAttachmentPickerInput.tsx": {
      "module": "src/ui/composer-attachment-picker-input.tsx",
      "exports": {
        "AttachmentPickerInput": "AttachmentPickerInput"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Composer attachment picker input | `packages/ui/src/components/chat/composer/input/ComposerAttachmentPickerInput.tsx` | `src/ui/composer-attachment-picker-input.tsx`: a nonvisual ref opens the system picker and delivers selected files to `onChange` | NSH has no file input element or rear-camera capture API. Camera mode opens the single-image picker. The native picker owns its returned files, so there is no camera temporary file for the component to copy or release. |
```

## Lifted props

- `captureAttachmentTarget?: () => () => boolean` supplies the pick-time ownership guard from `packages/ui/src/components/chat/composer/input/useComposerFilePicker.ts`. The React hook captures the runtime instance from `@/lib/runtime-switch`, the attachment slot from `@/sync/input-store`, and the open draft ID from `@/sync/session-ui-store`. When omitted, the picker forwards the selection while its ref remains attached, as the React component does.

## Native contract

The `ref` accepts an object or callback and exposes `click()`. The returned promise settles after the selection has been handled. Cancellation delivers no change. `onChange` receives the files at both `target.files` and `currentTarget.files`. The native picker starts each request with a fresh selection, so callers do not need to reset an input value. The file picker uses the composer's 20 MiB read limit. The event lists the name, type, and size of unread files in `oversizedFiles` so the caller can report them.

The fixtures tag the launchers and frames. The hidden React input has no painted box, label, or keyboard stop. The shared interaction plays the Tab path between launchers. Choosing or cancelling files happens in a system dialog outside both layout trees, so the headless behavior test uses `onPick` to answer the real native picker request.

Both fixtures expose callback and object refs, and both expose a camera launcher that replaces its draft after opening the picker. The React fixture routes the camera action through `useComposerFilePicker`, with the attachment slot unchanged. The native test verifies that the stale result produces no file and that a fresh request delivers the actual photo name, type and bytes. The system picker gives NSH an owned `File`, so the behavior check compares its bytes rather than requiring a redundant copy.
