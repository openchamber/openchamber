# useToolRowOpenActions for NSH

Port of `packages/ui/src/components/chat/message/parts/toolRow/useToolRowOpenActions.ts` to `src/ported/components/chat/message/parts/toolRow/useToolRowOpenActions.ts`. Both exports keep their names: `createToolRowOpenActions` and `useToolRowOpenActions`.

## What was replaced

| React | NSH |
|---|---|
| `element: HTMLElement` and `hasTextSelectionInside(element)` (`lib/textSelection`, `window.getSelection()`) | `selection: ToolRowSelection`, `{ selectedText }`. The row's `selectable` view reports its selection through `onSelectionChange`; the caller passes the current text. Non-empty text blocks the press, as a DOM selection inside the row does. |
| `React.MouseEvent` wrappers in `useToolRowOpenActions` (`event.currentTarget`) | `openApplyPatchFile(file, selection?)`, `handleMainRowClick(selection?)` and `handleQuickOpen()`. NSH's `PressEvent` reaches only the nearest listener, so there is no propagation to stop; the hook passes a no-op. |
| `Pick<KeyboardEvent, ...>` in `handleMainKeyDown` | `ToolRowKeyEvent`: `key` with optional `target`, `currentTarget`, `preventDefault` and `stopPropagation`. A native view's `onPress` already fires for Enter and Space with `clickCount` 0, so a NSH row normally needs only `onPress`. |
| `runtime: RuntimeAPIs` in `createToolRowOpenActions` | `ToolRowRuntime`: the `editor` and `runtime.isVSCode` it reads. A full `RuntimeAPIs` still fits. |
| `mobileActions: MobileAppActions` | `Pick<MobileAppActions, "openFiles">`. A full `MobileAppActions` still fits. |
| `useMobileAppActions` from `@/apps/mobileAppContext` (a React context nobody provides in NSH) | `useMobileAppActions` from the `mobile-app-scope` unit (`src/ui/mobile-app-scope.tsx`), whose NSH context `MobileAppScope` provides. Read inside `useHook`, it follows the scope of the component that hosts the hook. |
| `React.useContext(RuntimeAPIContext)` | Unchanged. Under `useHook`, `src/state/runtime-apis-bridge.ts` provides the context to every hook. |

`useToolRowOpenActions` runs under `useHook` (`src/state/hooks`), as its `useMemo` needs.

## Lifted dependencies

`components/chat/message/parts/toolDiffUtils.ts` and `components/chat/message/parts/applyPatchEditorAction.ts` are not in `shared-modules.json` (`toolDiffUtils` parses patches with `@pierre/diffs`), so the port imports only their types. Their functions come in as the optional argument field `toolDiffUtils: ToolRowDiffUtils` (`resolveToolQuickOpenTarget`, `getPrimaryToolPath`, `getPrimaryDiffFromMetadata`, `getFirstChangedLineFromMetadata`, `getApplyPatchFilePath`, `openApplyPatchFileInEditor`). Once both modules are admitted, the caller passes `{ ...toolDiffUtils, openApplyPatchFileInEditor }`.

Without the field the actions behave as if the helpers found nothing: no quick-open target, an edit row opens its input path without a line or diff, a patch row has no primary path and toggles, and an apply-patch file press only stops the press.

## Not ported

- `hasTextSelectionInside` itself: NSH has no synchronous query of the selection under a view.

## Who should import it

- `tool-part-content` (`components/chat/message/parts/toolRow/ToolPartContent.tsx`): `useToolRowOpenActions`.
- `expandable-tool-row` (`components/chat/engine/native/tools/expandableToolRow.tsx`): `createToolRowOpenActions`. The unit map marks it `cannot` (it drives DOM nodes), so its NSH counterpart, the native transcript's tool row, calls `createToolRowOpenActions` directly.

## Tests

`packages/ui` has no test of this module. `tests/ported/components/chat/message/parts/toolRow/useToolRowOpenActions.test.ts` covers `createToolRowOpenActions`: task rows and a runtime without an editor toggle, edit and write rows open the absolute path and stop the press, a row without a path toggles, selected text blocks a press, Enter and Space open only from the row itself, VS Code quick open shows the diff with a relative label, quick open without an editor opens the context panel at the truncated line and shows the files page, and apply-patch file presses respect the selection and a missing editor.
