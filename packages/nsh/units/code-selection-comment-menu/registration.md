# code-selection-comment-menu: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { CodeSelectionCommentMenuFixture } from "./fixtures/code-selection-comment-menu";
```

```tsx
  ["code-selection-comment-menu", CodeSelectionCommentMenuFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CodeSelectionCommentMenuFixture } from "./code-selection-comment-menu";
```

```ts
  ["code-selection-comment-menu", CodeSelectionCommentMenuFixture],
```

### packages/nsh/ui-units.json

```json
    "components/comments/CodeSelectionCommentMenu.tsx": {
      "module": "src/ui/code-selection-comment-menu.tsx",
      "exports": {
        "CodeSelectionCommentMenu": "CodeSelectionCommentMenu"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| code-selection-comment-menu | `components/comments/CodeSelectionCommentMenu.tsx` | `src/ui/code-selection-comment-menu.tsx` | `comments` is the shape the menu reads from React's `CodeSelectionComments` (a CodeMirror view plugin, which NSH does not run): `attach`, `getSnapshot`, `setHasCommentText`, `openComment`, `hide`; the snapshot carries the file, quote, anchor, comment mode and highlight rectangles in window coordinates. `useSyncExternalStore` is a signal refreshed by the `attach` callback. Saving adds a `file-quote` draft through the lifted drafts (below), hides the menu and focuses the chat input. The highlight overlay is an absolutely placed layer (`oc-chat-comment-rect` is `bg-interactive-selection/35`); it reaches the popup unit as `highlightOverlay`. Not ported: `menuRef` (`comments.setMenu`, used by React to keep the menu while the pointer is inside it), `fixed` positioning of the overlay (the popup unit places it). The fixture opens one state per run, chosen by `host.params.state` (React: `?state=`). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `drafts.target` | `useComposerDraftTarget(useEffectiveDirectory())` (`hooks/useComposerAddress.ts`, `hooks/useEffectiveDirectory.ts`) | no session: saving shows "select a session" |
| `drafts.add` | `useInlineCommentDraftStore` `addDraft` (`stores/useInlineCommentDraftStore.ts`) | same |
| `isMobile` | `useDeviceInfo().isMobile` (`lib/device.ts`) | `false` |
| `onFocusChatInput` | `focusChatInput` (`components/chat/composer/editor/dom.ts`) | nothing |

## Needs from other units

- Not written yet, used with React's names and props: `selection-comment-popup` (`SelectionCommentPopup`, plus `testID`, without `menuRef`), `inline-comment-input` (`InlineCommentInput`).
