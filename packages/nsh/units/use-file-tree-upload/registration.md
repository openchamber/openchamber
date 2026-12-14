## `packages/nsh/harness/Harness.tsx`

```tsx
import { fileTreeUploadFixtures } from "./fixtures/use-file-tree-upload";
  ...fileTreeUploadFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { fileTreeUploadFixtures } from "./use-file-tree-upload";
  ...fileTreeUploadFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/useFileTreeUpload.tsx": {
      "module": "src/ui/use-file-tree-upload.tsx",
      "exports": {
        "useFileTreeUpload": "useFileTreeUpload"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| File tree upload | `components/views/files/useFileTreeUpload.tsx` | `src/ui/use-file-tree-upload.tsx`: `useFileTreeUpload`, the native picker, batched writes and conflict confirmation | The host supplies `uploadFile` and the phone sheet decision. The toast accepts plain text, so batch failures use newline-separated descriptions. The shared native dialog owns the close button and its accessible name. |
```

## Lifted props

- `uploadFile` is `useRuntimeAPIs().files.uploadFile` from `@/hooks/useRuntimeAPIs`. With no upload capability `canUpload` is false and neither the picker nor direct upload starts.
- `bottomSheet` carries `isMobile && !tabletLayout` from `@/lib/device`, as used by React's shared dialog. The default is the centered dialog.

Read `canUpload`, `uploadingDirectory` and `hasUploadConflicts` inside the caller's reactive scope. The caller can use `hasUploadConflicts` to hide the screen behind the dialog from assistive technologies.

## Needs from other units

- `DialogContent` owns the dedicated close button. The landed dialog needs to translate its accessible name and expose its test ID for a pointer script. Its role and English name are covered headless, and the cross-runtime script reaches it through Tab.
- `toast` and `Toaster` need structured description rows for the batch's 2 px gaps and a space-joined clipboard value. The landed API takes a single string; the native toast retains every line using newlines.

## Fixture captures

The modal and the toast stack live at window level. The fixture registry has one entry for each state from `use-file-tree-upload.states.ts`, with the base name opening the default conflict. Use each state's viewport dimensions for both captures, including 390 × 800 for `use-file-tree-upload-narrow` and `use-file-tree-upload-phone`. The phone case selects the hosted mobile surface in React. The RTL case loads the Arabic catalog before uploading.

React's Close label is already screen-reader-only. The React fixture assigns the same label to the same button through `aria-label` so the clipped span does not appear as visible popup text in the dump. Filename rows use the platform tooltip in NSH. Chromium's `title` tooltip is browser chrome and does not appear in the React layout tree.

The browser file input becomes `Picker.pickFiles`. Native Shell's picker can return up to 100 files and reads up to 512 MiB per file; a name returned without bytes is reported through the size-limit error. The upload host still applies its own size limit.

Web and Electron use the Web Files API, hosted mobile and Capacitor expose the same capability through their connection, and VS Code's Files API does not expose upload. This unit leaves those React surfaces unchanged.
