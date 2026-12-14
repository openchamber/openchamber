# snippets-sidebar registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SnippetsSidebarFixture } from "./fixtures/snippets-sidebar";
  ["snippets-sidebar", SnippetsSidebarFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SnippetsSidebarFixture } from "./snippets-sidebar";
  ["snippets-sidebar", SnippetsSidebarFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/snippets/SnippetsSidebar.tsx": {
      "module": "src/ui/snippets-sidebar.tsx",
      "exports": {
        "SnippetsSidebar": "SnippetsSidebar"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Snippets sidebar | `sections/snippets/SnippetsSidebar.tsx` | `src/ui/snippets-sidebar.tsx`: sorted project and global snippets, count, create, selection, context menu, and unsaved-change and deletion dialogs | The Settings-scoped store and project picker data come from the host. Native menus and dialogs handle keyboard focus and dismissal. |
```

## Lifted props

- `snippets`, `selectedSnippetName`, `hasUnsavedChanges`, and `host` are the values and actions of `useSettingsSnippetsStore`. `hasUnsavedChanges` includes the presence of the captured editor draft, as in React. Use one stable adapter per Settings checkout and runtime; it retains the existing scope guard around destructive writes. Absence supplies the empty list and no mutations.
- `projectSelector` supplies the ordered projects and Settings-only selection adapter to `SettingsProjectSelector`.
- `finePointer` and `hoverCapable` are the host's current input capabilities. Fine pointer uses the context menu. A coarse pointer has the menu button; hover-capable wide surfaces can reveal it on hover or keyboard focus.

## Needs from other units

- `settings-project-selector` takes the lifted Settings selector props. `settings-section` supplies the shared section title class.

## Controls

- Snippet rows use button activation and show their selected state. Selecting another snippet or creating a new one asks before discarding unsaved edits. Activating the current row leaves its draft in place. Creating uses the shared name allocator including existing aliases.
- A right click or the native context menu key opens Delete. On a coarse pointer a named More button provides the same menu item. Selecting Delete opens a named dialog showing the affected snippet. Escape and Cancel leave it intact; while deleting, the confirmation button is disabled. On failure the dialog stays open and Delete is available again.
