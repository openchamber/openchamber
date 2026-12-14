# useMachineCheckoutNavigation for NSH

`packages/ui/src/hooks/useMachineCheckoutNavigation.ts` is not ported yet. Its one DOM read is in `useScrollToMachineCheckout`: `scrollElement: HTMLElement | null` and its `clientHeight`, to skip a scroll while the sidebar list is not laid out. Everything else (the reveal store, `revealMachineCheckout`, `useOnMachineCheckoutReveal`, `useRevealMachineCheckoutInTree`) is Zustand state and React effects that the hooks layer runs as React does. What blocks it is that its imports are not admitted:

| Import | Admitted |
|---|---|
| `stores/useSessionDisplayStore` (`resolveSidebarGrouping`, grouping and single-project setters) | no |
| `components/session/sidebar/sections/sectionActions` (`clearSidebarFocus`) | no |
| `components/session/sidebar/sessionSidebarRowModel` (`PROJECTS_CAPTION_COLLAPSE_KEY`, `sidebarSectionActivityKey`, the row model type) | no |
| `stores/useUIStore`, `lib/runtime-switch` (NSH's port) | yes |

## The port once they are admitted

The file stays as it is except for `useScrollToMachineCheckout`:

| React | NSH |
|---|---|
| `scrollElement: HTMLElement \| null`, `scrollElement.clientHeight === 0` | `listHeight: number`, the sidebar list's height from its `onLayout` (0 until laid out) |
| `virtualizer.scrollToIndex(index, { align: "start" })` | the native `List` ref's `scrollToIndex({ index, viewPosition: 0, animated: false })`; the hook keeps its `{ scrollToIndex }` parameter shape and the caller adapts the list ref |

## Lifted props

None; nothing is ported.

## Tests

packages/ui has no test of this hook.

## Importers

- `machine-row` (`components/sections/machines/MachineRow.tsx`): `revealMachineCheckout`
- `session-project-collection` (`components/session/sidebar/list/SessionProjectCollection.tsx`): `useRevealMachineCheckoutInTree`
- `session-sidebar-rows` (`components/session/sidebar/SessionSidebarRows.tsx`): `useScrollToMachineCheckout`
- `mobile-app` (`apps/MobileApp.tsx`) and `components/session/sidebar/shell/useSidebarSearchState.ts`: `useOnMachineCheckoutReveal`
