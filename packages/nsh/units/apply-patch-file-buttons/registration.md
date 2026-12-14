# apply-patch-file-buttons: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ApplyPatchFileButtonsFixture } from "./fixtures/apply-patch-file-buttons";
```

```tsx
  ["apply-patch-file-buttons", ApplyPatchFileButtonsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ApplyPatchFileButtonsFixture } from "./apply-patch-file-buttons";
```

```ts
  ["apply-patch-file-buttons", ApplyPatchFileButtonsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ApplyPatchFileButtons.tsx": {
      "module": "src/ui/apply-patch-file-buttons.tsx",
      "exports": {
        "ApplyPatchFileButtons": "ApplyPatchFileButtons"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| apply-patch-file-buttons | `components/chat/message/parts/ApplyPatchFileButtons.tsx` | `src/ui/apply-patch-file-buttons.tsx` | The file list (`getApplyPatchFileEntries(metadata, currentDirectory)`) is the lifted `fileEntries`; `metadata` and `currentDirectory` stay for React's signature. `onFileClick` receives the file without React's DOM event, so a caller cannot `stopPropagation` (NSH presses do not bubble to the row). `textClassName` is `textClass` (the fixture passes React's `typography-meta` as its NSH classes). `var(--tools-description)` is the `tools-description` token. React's `title` on a file that cannot open is a `TooltipContent` with its path. Not ported: `normal-case` (NSH buttons do not change case). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `fileEntries` | `getApplyPatchFileEntries(metadata, currentDirectory)` (`components/chat/message/parts/applyPatchFileEntries.ts`, which reads `toolDiffUtils`, `lib/metadataParse`, `lib/path-utils`) | no entries: nothing is drawn, as React draws nothing for one file or none |

## Needs from other units

- `file-type-icon` (not written yet): used with React's props (`filePath`, `className` as `class`).
- `text`: `Text` takes no `title`; the path tooltip sits on a wrapping view.
