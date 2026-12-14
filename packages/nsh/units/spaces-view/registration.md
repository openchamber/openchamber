# spaces-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpacesViewFixture } from "./fixtures/spaces-view";
  ["spaces-view", SpacesViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpacesViewFixture } from "./spaces-view";
  ["spaces-view", SpacesViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/SpacesView.tsx": {
      "module": "src/ui/spaces-view.tsx",
      "exports": { "SpacesView": "SpacesView" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```md
| SpacesView | `components/views/SpacesView.tsx` | `src/ui/spaces-view.tsx`: selected project's spaces, initial loading, empty, failure with retained rows, and the New Space dialog | Project selection uses the shared stores. The host supplies the journey and localized failure cause. |
```

## Lifted props

- `journey?: ReadonlyMap<string, SpaceEntry> | null`: the result of `useSpacesJourneyRead`, with null before the first complete list.
- `errorReason?: string | null`: the result of `spaceFailureText(t, failureOfError(error))` from the host. It can coexist with a previously read journey.

## Needs from other units

- `SettingsSection` accepts title and `headerAction`.
- `SpaceRow` accepts `entry` and `actions="menu"`; `NewSpaceDialog` accepts `open`, `onOpenChange` and `project`.

No adjacent React tests. Both fixtures drive the selected project, status reads, normalized project paths, stale rows, and the New Space trigger. The dialog's fields and actions belong to its own unit.
