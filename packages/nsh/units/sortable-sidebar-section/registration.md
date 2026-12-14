## `packages/nsh/harness/Harness.tsx`

```tsx
import { SortableSidebarSectionFixture } from "./fixtures/sortable-sidebar-section";
  ["sortable-sidebar-section", SortableSidebarSectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SortableSidebarSectionFixture } from "./sortable-sidebar-section";
  ["sortable-sidebar-section", SortableSidebarSectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/projects/SortableSidebarSection.tsx": {
      "module": "src/ui/sortable-sidebar-section.tsx",
      "exports": {
        "SortableSidebarSection": "SortableSidebarSection"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Sortable sidebar section | `packages/ui/src/components/session/sidebar/projects/SortableSidebarSection.tsx` | `src/ui/sortable-sidebar-section.tsx`: caption drag source, keyboard reordering, disabled semantics and source hiding | The sidebar owner supplies drag state, destinations, the floating copy and announcements. The DOM node and dnd-kit's ARIA role description have no native equivalent. |
```

## Lifted props

- `sortable` takes the section's drag state and translation from React's `@dnd-kit/sortable` and `@dnd-kit/utilities`. It also connects the section to the sidebar owner's start, move, step and finish handlers. Without it the wrapper lays out the children and exposes the named, focusable button without a drag coordinator, as `useSortable` does outside `DndContext`.
- `sortable.transition` takes the effective transform transition resolved by `useSortable` from `../rowDrag.ts`'s `ROW_SORT_TRANSITION`. Omit it when the transform should apply immediately.
- `sortable.instructions` takes the drag instructions from `@dnd-kit/core`'s `DndContext`. With no instructions supplied, the button has no extra description. The owner provides pickup, move and drop announcements.

## Control contract

- The sort handle is a button named by `label`. It stays in the tab order when disabled, but cannot pick up the section. Keyboard focus uses the same hover fill as React's global `:focus-visible` rule.
- Space or Enter on a focused handle picks it up. Up and Down move it between destinations; Space, Enter or Tab drops it. Escape cancels. The dialog-free interaction keeps focus on the source handle; keep section nodes keyed by `sectionId` when the owner reorders them.
- Mouse movement past 4 points starts a drag. A single touch must hold for 200 ms without moving more than 6 points. A normal click does not pick up the section. The owner moves the floating copy and decides the destination.
- A nested control keeps its own role, name and keyboard focus, even inside a disabled handle. Nested pointer controls stop propagation of their `onTouchStart` so the handle does not claim their gesture. NSH's responder payload does not expose the originating view or its role for React's `closest()` check.
- `sortable.register` receives a node lookup for each mounted section, including disabled drop targets. It returns a cleanup to remove the registration. The owner uses the native `ViewRef` to measure the section and draws the floating copy from its section data; DOM cloning is web-only. NSH exposes role, label, disabled and pressed state, and accepts the instructions as a description. It has no `aria-roledescription` field.
- The fixture runs the real React sensors to lift, move, drop and cancel. These transient states are listed in `interactions.json`; the static fixture covers enabled, disabled, empty, narrow and Arabic RTL.
- There are no React tests beside `SortableSidebarSection.tsx`. The `sectionDrag.ts` tests still cover the shared row-to-section mapping in its owning module.
