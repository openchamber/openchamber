# sortable-items registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SortableItemsFixture } from "./fixtures/sortable-items";
  ["sortable-items", SortableItemsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SortableItemsFixture } from "./sortable-items";
  ["sortable-items", SortableItemsFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "folder-received",
  "instance",
  "link",
  "pencil-ai",
  "rocket",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_folder_received from "./folder-received.svg";
import icon_instance from "./instance.svg";
import icon_link from "./link.svg";
import icon_pencil_ai from "./pencil-ai.svg";
import icon_rocket from "./rocket.svg";
  "alert": icon_alert,
  "folder-received": icon_folder_received,
  "instance": icon_instance,
  "link": icon_link,
  "pencil-ai": icon_pencil_ai,
  "rocket": icon_rocket,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/session/sidebar/projects/sortableItems.tsx": {
      "module": "src/ui/sortable-items.tsx",
      "exports": {
        "SortableProjectItem": "SortableProjectItem"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SortableProjectItem | `components/session/sidebar/projects/sortableItems.tsx` → `src/ui/sortable-items.tsx` | `useSortable` (dnd-kit) is not ported: the item does not drag itself; the list that owns the order drags it and passes `isDragging` (React hides the dragged item the same way), and the sort transform and drag activator have no counterpart. The `group/project` hover and focus-within reveal is a hover and focus-within signal on the header. `oc-actions-mask` (the label fading under the hover actions) and its `--oc-actions-reserve` padding are not ported: the label truncates at its box. `@container` and `pointer-fine:hidden` have no counterpart: the menu button shows only when actions always show or on the mobile variant. The icon buttons' vertical centering is an `inset-y-0` row instead of `top-1/2 -translate-y-1/2`. A picker option's `title` is its accessibility label. The project picker's `max-h-[min(360px,var(--available-height))]` is `max-h-[360px]`. |
```

## Lifted props

- `isDragging?: boolean`: `useSortable` (`@dnd-kit/sortable`). Absent: not dragging.
- `folderMissing?: boolean`: `./useProjectFolderMissing` (probes the folder through `opencodeClient`). Absent: not missing.
- `hasPairedMachines?: boolean`: `hooks/useMachines` `useHasPairedMachines`. Absent: false.
- `directoryOnOwnServer?: boolean`: `lib/locations/traits` `traitsOf(projectDirectory).ownServer`. Absent: false.
- `openMachineWorkDialog?: (request) => void`: `components/machine-work/machineWorkDialogState`.
- `copyText?: (value) => Promise<{ ok: boolean }>`: `lib/clipboard`. Absent: NSH's `Clipboard.writeText`.
- `revealLabelKey?: I18nKey`: `lib/utils` `getRevealLabelKey()`. Absent: chosen from NSH's `platform.os` as React chooses it.
- `resolveProjectIcon?: (projectIcon) => IconName | null`, `resolveProjectColor?: (projectColor) => string | null`, `projectIconImageSrc?: (projectId) => string | null`: `lib/projectMeta` (`PROJECT_ICON_MAP`, `resolveProjectColor`, `ProjectIconImage`'s runtime object URL) and `contexts/useThemeSystem` for the image's theme. Absent: the folder icon, no tint, no image.

## Needs from other units

- `crossfade-zone-headers`: `CrossfadeZoneHeader` takes `ViewProps` (written on `write/crossfade-zone-headers`).
- `directory-action-indicator`: `DirectoryActionIndicator` with React's props (`directory`, `className`).
- `dropdown-menu`: a `title` (tooltip) on `DropdownMenuItem`.

## React fixture

`SortableProjectItem` needs dnd-kit's and the theme's contexts: the fixture wraps it in `DndContext`, `SortableContext` and `LogoProviders` (theme and i18n). `AdoptMenus` moves the portal under the fixture root, and `Tagger` marks its items in `projectMenuKeys` order. The reference supplies a missing result for the synthetic folder through the real availability probe. Both fixtures accept `state=<frame id>` for an isolated case.

The behavior checks map the React file-manager labels and reveal callback, absent reveal action, exact copied path, and the source board callback and its repository and handler requirements. Context-menu right-click is covered by the native behavior test; the shared interaction format has no right-click step.
