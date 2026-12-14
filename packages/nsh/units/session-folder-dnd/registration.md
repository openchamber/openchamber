# session-folder-dnd registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionFolderDndFixture } from "./fixtures/session-folder-dnd";
  ["session-folder-dnd", SessionFolderDndFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionFolderDndFixture } from "./session-folder-dnd";
  ["session-folder-dnd", SessionFolderDndFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/folders/sessionFolderDnd.tsx": {
      "module": "src/ui/session-folder-dnd.tsx",
      "exports": {
        "SessionFolderOwnersProvider": "SessionFolderOwnersProvider",
        "DraggableSessionRow": "DraggableSessionRow",
        "DroppableFolderWrapper": "DroppableFolderWrapper",
        "SessionFolderDndScope": "SessionFolderDndScope"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Session folder drag and drop | `session/sidebar/folders/sessionFolderDnd.tsx` | `src/ui/session-folder-dnd.tsx`: `SessionFolderDndScope`, `DraggableSessionRow`, `DroppableFolderWrapper`, `SessionFolderOwnersProvider`. The source stays in place and dims. The pointer picks the folder under it; only an eligible drop with matching owners reports a move. | The caller supplies the native preview and scroll bounds. This scope does not discover scroll ancestors or auto-scroll them. Native accessibility has no equivalent to dnd-kit's role description or live announcements. |
```

## Lifted props

- `DroppableFolderWrapper.isArchivedFolderScope`: the result of `isArchivedFolderScope(scopeKey)` from `sessions/sessionFolderIdentity.ts`. Omitted means an ordinary scope. The caller must pass the result for archived scopes.
- `SessionFolderDndScope.renderDragPreview`: renders the native result of `copyDragSource` and `RowDragPreview` for the picked session. With no copy, there is no overlay. `hasFolders` gates the overlay, not drag activation.
- `SessionFolderDndScope.dragListBounds`: the first scroll ancestor's page bounds from `keepRowInList` in `rowDrag.ts`. With no bounds, only the horizontal movement is clamped, as in React.
- `DraggableSessionRow.canStartDrag`: the native adapter for `pressLiftsRow` in `rowDrag.ts`. Omitted allows presses on the row itself. The caller must exclude embedded buttons, links, and other controls unless they are drag handles.

## Interaction coverage

- Rows are buttons named by their contents. Tab still stops at an archived or owner-disabled row; Space, Return, and the arrows do not pick it up. The folder wrapper adds no role, name, or focus stop to its child. `interactions.json` records the Tab sequences and their accessible results.
- A primary mouse drag begins past 4 points. Touch begins after 200 ms if the finger has stayed within 6 points. Escape cancels a live drag; focus is not sent to the folder or the preview. The preview is inaccessible and does not intercept input.
- The interaction file's step vocabulary has no pointer drag. The native behavior test drives drag, touch, hover over a folder, drop, and cancellation through the pointer and keyboard APIs.
- `sessionFolderDnd.behavior.test.tsx`: dropping on a folder reports the session id, folder id, scope key, target owner, and source owner exactly once.
- `sessionFolderCollision.test.ts`: the session pointer selects only folders and clears outside them. Its keyboard fallback and sortable header branches belong to the outer sortable DnD context; this scope has no keyboard sensor and registers only session sources and folder targets.

## Needs from other units

- `row-drag-preview`: draws the native copy with the sidebar fill and tile layer. The fixture supplies its own session content to the preview slot. Full preview chrome and automatic scrolling need the preview and scroller units.
- Native sidebar composition: React can inspect whether the initial target is an embedded control and find the nearest scroll ancestor. NSH callers pass the native target decision and the list bounds.
- `sessionFolderIdentity.ts` is unadmitted. The unit consumes the archived-scope result and uses native registrations for targets. The React DnD id prefixes are private to dnd-kit.
- dnd-kit supplies English screen-reader instructions and announcements outside the OpenChamber catalog. NSH exposes the button, its name, disabled and pressed state without adding untranslated instructions or announcing keyboard dragging that this scope cannot start.
