# snippet-quick-create-dialog registration

The dialog is modal, so each state is its own fixture unit: one `SnippetQuickCreateDialogFixture` registered under every state id, picking its state from `host.params.unit` in NSH and from the page's `unit` query parameter in React.

## packages/nsh/harness/Harness.tsx

```tsx
import { SnippetQuickCreateDialogFixture } from "./fixtures/snippet-quick-create-dialog";
  ["snippet-quick-create-dialog", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-suggested-taken", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-new", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-named", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-taken", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-invalid", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-failed", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-pending", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-long", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-narrow", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-rtl", SnippetQuickCreateDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SnippetQuickCreateDialogFixture } from "./snippet-quick-create-dialog";
  ["snippet-quick-create-dialog", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-suggested-taken", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-new", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-named", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-taken", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-invalid", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-failed", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-pending", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-long", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-narrow", SnippetQuickCreateDialogFixture],
  ["snippet-quick-create-dialog-rtl", SnippetQuickCreateDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/snippets/SnippetQuickCreateDialog.tsx": {
      "module": "src/ui/snippet-quick-create-dialog.tsx",
      "exports": {
        "SnippetQuickCreateDialog": "SnippetQuickCreateDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Snippet quick create dialog | `snippets/SnippetQuickCreateDialog.tsx`, `lib/snippetNames.ts` (shared) | `src/ui/snippet-quick-create-dialog.tsx` on the ported dialog, input, select, textarea, button and toast: the suggested name, the name normalized as typed, the taken / invalid / saved-as status line (a polite live region), the scope select, Return in the name and Cmd/Ctrl+Return in the text save, "Saving..." while the store writes, success and failure toasts | The snippets store is not admitted: its values are the lifted props below. The `<form>`'s submit is the name field's Return. `rows={6}` is a 118 px minimum field height: six 18 px lines and the 10 px top padding; `max-h-[40vh]` is 40 % of the window's height |
```

## Lifted props

All from `@/stores/useSnippetsStore` (not in shared-modules.json); the types are imported with `import type`.

- `quickCreate?: SnippetQuickCreate | null` — `state.quickCreate`. Absent: the dialog is closed.
- `closeQuickCreate?: () => void` — `state.closeQuickCreate`.
- `snippets?: readonly Snippet[]` — `state.snippets`. Absent: none, so every valid name is free.
- `loadSnippets?: () => Promise<boolean>` — `state.loadSnippets`, called once when the form opens.
- `createSnippet?: CreateSnippet` — `state.createSnippet`. Absent: a save fails with the "could not save" toast.

## Needs from other units

- `input` (`src/ui/input/input.tsx`): its accessibility node does not report `invalid` to tests (React sets `aria-invalid`); the unit passes `invalid` and the field edge turns red.
