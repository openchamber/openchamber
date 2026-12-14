## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileDiscardDialogFixture, fileDiscardDialogStateFixtures } from "./fixtures/render-file-discard-dialog";
  ["render-file-discard-dialog", FileDiscardDialogFixture],
  ...fileDiscardDialogStateFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { FileDiscardDialogFixture, fileDiscardDialogStateFixtures } from "./render-file-discard-dialog";
  ["render-file-discard-dialog", FileDiscardDialogFixture],
  ...fileDiscardDialogStateFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/view/renderFileDiscardDialog.tsx": {
      "module": "src/ui/render-file-discard-dialog.tsx",
      "exports": {
        "renderFileDiscardDialog": "renderFileDiscardDialog"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File discard dialog | `packages/ui/src/components/views/files/view/renderFileDiscardDialog.tsx` | `src/ui/render-file-discard-dialog.tsx`: controlled canvas and draft prompts on the shared dialog | File writes, tab changes and pending-close state belong to the caller. Native file rows use a platform hover hint in place of the browser's `title` bubble. |
```

## `packages/nsh/theme/derived.json`

```json
    "file-discard-save": {
      "light": "var(--status-success-background)",
      "dark": { "over": ["color-mix(in srgb, var(--foreground) 1%, transparent)", "var(--status-success-background)"] }
    },
    "file-discard-save-hover": {
      "over": ["var(--interactive-hover)", "color-mix(in oklab, var(--status-success) 20%, transparent)"]
    },
    "file-discard-save-focus": {
      "over": ["var(--interactive-hover)", "var(--status-success-background)"]
    },
    "file-discard-discard-focus": {
      "light": { "over": ["var(--interactive-hover)", "color-mix(in srgb, var(--status-error) 7%, var(--background))"] },
      "dark": { "over": ["var(--interactive-hover)", "color-mix(in srgb, var(--status-error) 9%, transparent)"] }
    },
```

Regenerate `packages/nsh/theme/themes/*.theme.json` with `node theme/codegen.mjs` from `packages/nsh` on the verification machine. There are no icon or shared-module registry additions.

## Lifted props

- `closeState.confirmDiscardOpen` and `closeState.setConfirmDiscardOpen` come from `useFileClosing.tsx`'s `useFileCloseState`. The default is closed, with no setter to notify.
- `draft.isSaving` comes from `useFileSaving.tsx`'s `useFileDraft`. The default is false.
- `fileClosing.askedDraftClose`, `savingDrafts`, `saveAndContinue`, `discardAndContinue`, `saveDraftsAndClose` and `discardDraftsAndClose` come from `useFileClosing.tsx`'s `useFileClosing`. The defaults are no pending close, no active save and no action callbacks.
- The existing `t` override keeps its React signature. Without it the helper uses NSH's `t`.

## Needs from other units

- `DialogContent` has no scrolling popup content slot. The draft list scrolls within the native popup on short windows so the actions stay reachable. React scrolls the entire popup.
- NSH has no `listitem` accessibility role. The list exposes each filename as text with the full path as its description. An NSH web host uses `li` for the file rows.

## Fixture capture

The default fixture opens the draft prompt with two files. Each state ID is also a fixture alias in both lanes. The Native Shell fixture additionally accepts `host.params.state`, and the React fixture accepts `?state=` or a hash. Capture one state per window because the shared dialog mounts over the window; use the state's `width` and `height` as the viewport, including 320 by 480 for the narrow state so the footer breakpoint applies.

The headless test checks the default capture and shared geometry in every state. If the batch combines the per-state nodes into `react.{light,dark}.layout.json`, the test also checks each tagged part against its state-specific capture.

Save and Discard are the two buttons, in that tab order. Opening leaves the buttons unfocused. Tab skips disabled Save and wraps within the modal. Enter and Space activate the focused button. Escape and a backdrop press leave it open. The headless backdrop test presses its top-left inset so the pointer lands outside the centered popup.

`unsavedText.test.tsx` tests the React file-editing hooks and does not render this helper. The unit tests cover the corresponding UI boundary: pending paths, save and discard routing, and leaving a failed save open to retry.
