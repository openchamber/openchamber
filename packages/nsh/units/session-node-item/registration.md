# Session node item registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionNodeItemFixture } from "./fixtures/session-node-item";
```

```tsx
  ["session-node-item", SessionNodeItemFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionNodeItemFixture } from "./session-node-item";
```

```tsx
  ["session-node-item", SessionNodeItemFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/sessions/SessionNodeItem.tsx": {
      "module": "src/ui/session-node-item.tsx",
      "exports": {
        "SessionNodeItem": "SessionNodeItem"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `SessionNodeItem` | `packages/ui/src/components/session/sidebar/sessions/SessionNodeItem.tsx` | `src/ui/session-node-item.tsx` | Composes the native sidebar row, actions, drag target, tooltip, rename and child rows. The host supplies live row state and runtime actions. |
```

## Lifted props

- `liveNode`, `place`, `rowContext`, `liveState`, `work` and `showsOpenHiddenSession` carry the corresponding React hook results. The caller subscribes to the underlying stores once per row. `rowContext` includes resolved guest mark precedence and tracker references; `place` includes the tracker owner directory even when the row is shown under another project.
- `isVSCode`, `hasListedChildren`, `hidePinnedMarker`, and `isPinnedSession` carry the runtime flag and the results of `listedChildren`, `isPinnedZoneRowKey`, and `isSessionPinned`. `expansionKey` and `rowPaddingStart` can supply geometry and expansion values from the owning list.
- `actionLayout` carries the `resolveSessionRowActionLayout` result. Callers that depend on action reservation, layout scales or VS Code hover behavior should pass the resolved value.
- `selectionModeEnabled`, `isRowSelected`, and `selectRow` carry selection behavior from `useSessionRowInteractions`. The default dispatches normal row selection.
- `onOpenBlockingRequest` performs the owning runtime's target resolution and waiting page reveal. `onOpenGuestMark` handles URL and panel opening; the row selects its session before handing off a panel mark. `openTrackerItem` receives the target URL and tracker directory.
- `updatedLabel`, `compactUpdatedLabel`, and `recap` carry the formatted date labels and eligible recap. `menuSupport` provides the existing native row-menu host bindings.

## Needs from other units

- Import the pending child units by their registry names; no substitutes are installed here. This row does not own badge appearance, timer, rename focus, menu content, or drag handling.
- The DOM-specific scroll-dismissed tooltip, row position hold before opening a request, and CSS action-mask measurement are not replicated. The host handles scroll anchoring and may supply resolved layout classes.
- Marks and tracker store precedence, masked active-row styling, and VS Code editor routing require follow-up fixture coverage. The two fixtures cover row layouts, mixed machine rows, expander, selection, waiting child, rename, archived, failed, untitled and narrow RTL states.
