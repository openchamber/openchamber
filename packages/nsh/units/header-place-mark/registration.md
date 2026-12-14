# Header place mark

## `packages/nsh/harness/Harness.tsx`

```ts
import { HeaderPlaceMarkFixture } from "./fixtures/header-place-mark";
  ["header-place-mark", HeaderPlaceMarkFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { HeaderPlaceMarkFixture } from "./header-place-mark";
  ["header-place-mark", HeaderPlaceMarkFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/spaces/HeaderPlaceMark.tsx": {
      "module": "src/ui/header-place-mark.tsx",
      "exports": {
        "HeaderPlaceMark": "HeaderPlaceMark"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
  "instance",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
import icon_instance from "./instance.svg";
  "alert": icon_alert,
  "instance": icon_instance,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Header place mark | `session/spaces/HeaderPlaceMark.tsx` | `src/ui/header-place-mark.tsx`; both `HeaderPlaceMark.test.tsx` cases are covered | The caller supplies the location, machine, space name and folder-watch results. NSH shows the translated title hints in its own tooltip; Chromium paints `title` outside the fixture's DOM. |
```

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `nodeId` | `@/lib/locations/location`, `nodeIdOfLocation(directory)` | No machine mark. |
| `nodeMark` | `@/lib/locations/nodes-store`, `useNodeMark(nodeId)`; only the `name` field is read | A known node ID still shows the translated unnamed-machine label. |
| `folderGone` | `@/lib/locations/folderPresence`, `useWatchedFolderGone(draft ? null : directory)` | No warning; the branch remains visible if supplied. Drafts do not watch the folder. |
| `spaceName` | `@/lib/spaces/space-mark`, `useSpaceNameOf(directory)` | No space mark; the machine and branch rules still apply. |

## Needs from other units

None.

## Interaction evidence

The marks are static text with decorative icons. They have no press, tab stop or disabled state. The browser's machine and space `title` hints are not DOM nodes; the shared hover scenarios target the actual spans, and the NSH behavior test checks the hint text and dismissal. The React fixture seeds the real stores and answers its folder-stat requests with unknown results so they cannot change the seeded folder presence.
