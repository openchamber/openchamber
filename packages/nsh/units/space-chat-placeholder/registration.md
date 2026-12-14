# space-chat-placeholder registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpaceChatPlaceholderFixture } from "./fixtures/space-chat-placeholder";
```

```tsx
  ["space-chat-placeholder", SpaceChatPlaceholderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpaceChatPlaceholderFixture } from "./space-chat-placeholder";
```

```ts
  ["space-chat-placeholder", SpaceChatPlaceholderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceChatPlaceholder.tsx": {
      "module": "src/ui/space-chat-placeholder.tsx",
      "exports": {
        "SpaceChatPlaceholder": "SpaceChatPlaceholder"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
```

```ts
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```md
| Space chat placeholder | `session/spaces/SpaceChatPlaceholder.tsx` | `src/ui/space-chat-placeholder.tsx`: nothing for a directory that is not a known space; a stopped space with Start (sent once) and its description, otherwise the unavailable title with the space's status lines (stopped lines hidden while a stopped space has no action) | `bg-[color-mix(in_srgb,currentColor_10%,transparent)]` is `bg-muted-foreground/10`, the same color (the circle's current color is `muted-foreground`); `data-space-chat-placeholder` (no DOM to query) |
```

## Lifted props

- `spaceId?: string | null` stands for `lib/locations/location` (`spaceIdOfLocation(directory)`). Absent, no space: nothing is drawn.
- `entry?: SpaceEntry` and `action?: SpaceActionState` stand for `lib/spaces/spaces-store` (`journey.get(spaceId)`, `actions.get(spaceId)`). Absent entry: nothing is drawn.
- `spaceMenuActions?` and `runSpaceAction?` stand for `lib/spaces/space-repair` (`spaceMenuActionsOf(entry)`, `runSpaceAction`). Absent, no Start is offered. Each fixture state's `menu` is what `spaceMenuActionsOf` returns for its entry.

## Needs from other units

- `space-status`: `SpaceStatusLines` (`spaceId`, `class`, `hideStopped`, `testID`).
