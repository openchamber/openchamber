# permission-card registration

### packages/nsh/harness/Harness.tsx

```tsx
import { PermissionCardFixture, PermissionCardOfflineFixture, PermissionCardShortcutsFixture } from "./fixtures/permission-card";
```

```tsx
  ["permission-card", PermissionCardFixture],
  ["permission-card-offline", PermissionCardOfflineFixture],
  ["permission-card-shortcuts", PermissionCardShortcutsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { PermissionCardFixture, PermissionCardOfflineFixture, PermissionCardShortcutsFixture } from "./permission-card";
```

```ts
  ["permission-card", PermissionCardFixture],
  ["permission-card-offline", PermissionCardOfflineFixture],
  ["permission-card-shortcuts", PermissionCardShortcutsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/PermissionCard.tsx": {
      "module": "src/ui/permission-card.tsx",
      "exports": {
        "PermissionRequestContent": "PermissionRequestContent",
        "PermissionActions": "PermissionActions",
        "PermissionCard": "PermissionCard"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "time",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
```

```ts
  "time": icon_time,
```

`src/ui/icons/time.svg` (written by `node tools/icons.mjs`) is committed.

### packages/nsh/DOCUMENTATION.md

```md
| Permission card | `chat/PermissionCard.tsx` | `src/ui/permission-card.tsx`: `PermissionRequestContent` (safety hold, message, summary title and targets, shell, edit/patch, write, fetch and generic bodies, file previews, the "Show details" disclosure), `PermissionActions` (inline and dock; once/always/deny, always only when savable with its pattern label and full-pattern tooltip, shortcut hints, responding and offline block the reply) and `PermissionCard` | The heading `dir="auto"` texts take the layout direction; `<pre>` blocks are one text with `writingDirection: "ltr"`; the inline responding spinner is a static ring (React's `animate-spin` border ring). `PermissionCard.test.ts` tests `permissionCardPatterns`, `permissionFilePreviews`, `permissionSummary` and `usePermissionResponse`, modules that are not admitted; they come with those modules' admission, and the unit's tests check what it draws from their results |
```

## Lifted props

`PermissionRequestContent`:
- `summary?: PermissionSummary` ← `chat/permissionSummary.ts` `summarizePermission(action, resources, permissionSummaryMetadataSchema.parse(metadata), hasMetadata)`; absent, the module's default branch for an unknown tool without targets (`chat.permissionCard.summary.tool` with the action, metadata not explained).
- `isShellAction?: boolean` ← `permissionSummary.isShellAction(action)`; absent, `false`.
- `visiblePatterns?: string[]` ← `chat/permissionCardPatterns.ts` `getVisiblePermissionPatterns(resources, bashCommand)`; absent, `[]`.
- `filePreviews?: { file, patch }[]` ← `chat/permissionFilePreviews.ts` `permissionFilePreviewsSchema.parse(metadata.files)`; absent, `[]`.
- `sourceCommand?: string` ← the module's `useSourceShellCommand` (`chatColumnSession`, `sync/directory-sync-hooks`, `hooks/useFetchedSessionMessageParts`, `permissionSummary.shellCommandOfCall`); absent, `undefined`.
- `displayPath?: (path) => string` ← `lib/utils.ts` `formatPathForDisplay(path, useDirectoryStore().homeDirectory)`; absent, the path as is.

`PermissionActions`:
- `offline?: boolean` ← `connection/connectionRecovery.ts` `useChatActionUnavailable()`; absent, `false`.
- `canSave?: boolean` ← `permissionSummary.canSavePermission(permission.save)`; absent, `false`.
- `savePatterns?: string[]` ← `permissionSummary.describeSavePatterns(action, save)` mapped through `formatPathForDisplay` with the home directory; absent, `[]` ("Always allow").
- `shortcutHints?: { permission_allow_once?, permission_allow_always?, permission_deny? }` ← `lib/shortcuts` `formatShortcutForDisplay(getEffectiveShortcutCombo(id, useUIStore().shortcutOverrides), '')`; absent, no hints.

`PermissionCard`:
- `permissionResponse?: { isResponding, hasResponded, respond }` ← `chat/usePermissionResponse.ts` (the server reply, the keyboard shortcuts per column); absent, a press hides the card and calls `onResponse`.
- `isFromSubagent?: boolean` ← `chat/requestSource.ts` `useIsRequestFromSubagent(sessionID)`; absent, `false`. The subagent badge has no fixture state: React reaches it only with a session tree in the sync store.
- `content`, `actions`: the lifted props above, passed to the two parts.

## Needs from other units

- highlighted-code: `HighlightedCode` with `language`, `code`, `wrap` and a `class` for React's inline `style` (padding 8, 12.5/20 text, radius 4, background).
- chat-diff-preview: `DiffPreview` (`diff`, `filePath`) and `WritePreview` (`content`, `filePath`).
- permission-tool-presentation: `getPermissionToolPresentation` and `getToolDisplayName`.
