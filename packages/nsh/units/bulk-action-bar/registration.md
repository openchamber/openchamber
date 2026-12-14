# Bulk action bar registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { BulkActionBarEmptyMenuFixture, BulkActionBarFixture, BulkActionBarOpenFixture, BulkActionBarRtlMenuFixture } from "./fixtures/bulk-action-bar";
  ["bulk-action-bar", BulkActionBarFixture],
  ["bulk-action-bar-open", BulkActionBarOpenFixture],
  ["bulk-action-bar-open-empty", BulkActionBarEmptyMenuFixture],
  ["bulk-action-bar-open-rtl", BulkActionBarRtlMenuFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { BulkActionBarEmptyMenuFixture, BulkActionBarFixture, BulkActionBarOpenFixture, BulkActionBarRtlMenuFixture } from "./bulk-action-bar";
  ["bulk-action-bar", BulkActionBarFixture],
  ["bulk-action-bar-open", BulkActionBarOpenFixture],
  ["bulk-action-bar-open-empty", BulkActionBarEmptyMenuFixture],
  ["bulk-action-bar-open-rtl", BulkActionBarRtlMenuFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/folders/BulkActionBar.tsx": {
      "module": "src/ui/bulk-action-bar.tsx",
      "exports": {
        "BulkActionBar": "BulkActionBar"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "inbox-unarchive",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_inbox_unarchive from "./inbox-unarchive.svg";
  "inbox-unarchive": icon_inbox_unarchive,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Bulk action bar | `packages/ui/src/components/session/sidebar/folders/BulkActionBar.tsx` | `src/ui/bulk-action-bar.tsx`: selection count, folder menu, archive and restore, mark done, delete, exit, and button hints | Button `type` and `asChild` have no native equivalent; native menu and tooltip attach to the button view. The native long-press event cannot distinguish a pen from other pointers. There are no direct React tests of this module. |
```

## Lifted props

None. `scopeFolders` and `unavailable` already come from the React caller. `SessionFolder` is a type-only import from `stores/useSessionFoldersStore`.

## Needs from other units

None. The landed dropdown menu and tooltip supply native overlay placement and menu navigation. The open fixture aliases keep one menu open at a time; the base fixture starts closed so input sequences exercise the trigger.

The owner-scoped store actions in `SessionBulkActions.behavior.test.tsx` are tested on the parent component, which mocks out this bar. This unit's tests cover the same callback boundary by selecting a folder and checking its ID, creating a folder, and removing the selection from its folders.
