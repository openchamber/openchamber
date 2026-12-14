# source-board-reply registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardReplyFixture } from "./fixtures/source-board-reply";
  ["source-board-reply", SourceBoardReplyFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardReplyFixture } from "./source-board-reply";
  ["source-board-reply", SourceBoardReplyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardReply.tsx": {
      "module": "src/ui/source-board-reply.tsx",
      "exports": {
        "SourceBoardReply": "SourceBoardReply",
        "SourceBoardTrackerReply": "SourceBoardTrackerReply"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
  "chat-thread",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_1 from "./chat-1.svg";
import icon_chat_thread from "./chat-thread.svg";
  "chat-1": icon_chat_1,
  "chat-thread": icon_chat_thread,
```

(`node tools/icons.mjs` writes both; the SVG files are committed.)

## packages/nsh/DOCUMENTATION.md

```md
| SourceBoardReply, SourceBoardTrackerReply | `components/sourceBoard/SourceBoardReply.tsx` | `src/ui/source-board-reply.tsx` | The source-control API, the provider descriptor, the shortcut label and the idempotency key are lifted props; the comment, thread, verdict and vote flows, their toasts and the refresh are React's. The `<section aria-label>` is a `region` with the label. `ButtonTooltip` is `Tooltip` (the action-toolbar unit does not export it). A busy action shows the spinner in place of its icon, as React. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `sourceControl` | `useRuntimeAPIs().sourceControl` (`hooks/useRuntimeAPIs`), the five calls used; absent: every action does nothing |
| `descriptor` | `useSourceControlProvider(reference.provider)` of `lib/source-control/providers/registry`; absent: `unknownProviderDescriptor(reference.provider)`, the registry's own fallback (no reviews, no threads) |
| `commentShortcut` | `formatShortcutForDisplay("mod+enter")` of `lib/shortcuts`; absent: the Comment tooltip shows no shortcut |
| `newMutationKey` | `newMutationKey()` of `components/sourceBoard/mutationKey`; absent: `crypto.randomUUID()` |

## Needs from other units

- `reference-markdown-editor` (not written yet): `ReferenceMarkdownEditor` with React's props `value`, `onChange`, `onSubmit`, `onCancel`, `placeholder`, `disabled`, `field`; React's `aria-label` is passed as `accessibilityLabel`, plus `testID` on its editable field (the behavior test and interactions type into it; the React fixture tags React's `[contenteditable]`).
- `source-board-votes` (not written yet): `SourceBoardVotes` with `labels`, `votes`, `onChange`, `disabled`.
- `tracker-reply` (not written yet): `TrackerReply` with `item`, `onRefresh`.
- `action-toolbar`: no `ButtonTooltip` export.

## Fixture notes

The React fixture provides `RuntimeAPIContext` (web APIs whose five source-control calls never settle, as the NSH fixture's do), without which `useRuntimeAPIs` throws and nothing draws. Both fixtures also draw a discussion and `SourceBoardTrackerReply` with and without tracker comments. Both fixtures use the same descriptors, built from `unknownProviderDescriptor` with GitHub-like verdict reviews, GitLab-like threads, Gerrit-like votes and a provider without reviews; the React fixture puts them in the provider registry.
