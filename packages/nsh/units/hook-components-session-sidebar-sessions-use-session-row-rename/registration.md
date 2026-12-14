# useSessionRowRename for NSH

`packages/ui/src/components/session/sidebar/sessions/useSessionRowRename.ts` is ported to `src/ported/components/session/sidebar/sessions/useSessionRowRename.ts`. The export keeps its name and input; it runs under `useHook` (`src/state/hooks`).

## What was replaced

| React | NSH |
|---|---|
| `renameInputRef: RefObject<HTMLInputElement>` | `renameInputRef: RefObject<InputRef>`, plus `bindRenameInput(ref)` for the input's `ref` callback |
| `formRef: RefObject<HTMLFormElement>` | `formRef: RefObject<ViewRef>`, plus `bindForm(ref)` for the form view's `ref` callback |
| a `document` `mousedown` listener that saves the draft when the press lands outside `[data-session-rename-form]` | `handleFormFocusOut`, for the form view's `onFocusOut`: it saves the current draft when the keyboard focus leaves the rename form while editing. NSH has no document-wide pointer listener; a press elsewhere that takes the focus ends the rename the same way. |
| `input.focus(); input.select()` once the DOM input shows the new title | `focus()` and `setSelection(0, title.length)` on the `InputRef`, run from the layout effect or, when the input mounts after the hook's commit, from `bindRenameInput`. NSH's controlled input holds the value it was given, so the DOM `input.value === editTitle` guard has no counterpart. |

## Not ported

- A press on a view that does not take the focus (empty sidebar space) does not end the rename in NSH, because no document-wide press listener exists. The caller can end it from its own `onPressOutside` where it has an overlay.

## Tests

packages/ui has no test of this hook. `tests/ported/components/session/sidebar/sessions/use-session-row-rename.test.tsx` covers focus and select-all on start, saving the draft once when the focus leaves the form, and no save outside a rename.

## Importers

- `session-node-item` (`components/session/sidebar/sessions/SessionNodeItem.tsx`)
