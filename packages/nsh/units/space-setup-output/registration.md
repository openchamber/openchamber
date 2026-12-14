# Space setup output registration

### `packages/nsh/harness/Harness.tsx`

```ts
import { SpaceSetupOutputDialogFixture, spaceSetupOutputFixtures } from "./fixtures/space-setup-output";
  ["space-setup-output", SpaceSetupOutputDialogFixture],
  ...spaceSetupOutputFixtures,
```

### `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SpaceSetupOutputDialogFixture, spaceSetupOutputFixtures } from "./space-setup-output";
  ["space-setup-output", SpaceSetupOutputDialogFixture],
  ...spaceSetupOutputFixtures,
```

### `packages/nsh/ui-units.json`

```json
    "components/session/spaces/SpaceSetupOutput.tsx": {
      "module": "src/ui/space-setup-output.tsx",
      "exports": {
        "SpaceSetupOutputDialog": "SpaceSetupOutputDialog"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```md
| Space setup output | `packages/ui/src/components/session/spaces/SpaceSetupOutput.tsx` | `src/ui/space-setup-output.tsx`: desktop dialog, mobile sheet, command output and per-domain access states | The host supplies space state, reads and actions. The native dialog owns focus and its built-in close label. NSH has no list-item role. No colocated React tests. |
```

No icon, theme or shared-module registration changes. `loader-4` and the theme tokens are already registered.

## Lifted props

| Prop | Source and default |
|---|---|
| `spaceId`, `entry` | `lib/spaces/spaces-store.ts`: selected dialog id and journey entry. Without an id the dialog is closed. Without an entry the name is empty, retry is disabled and there are no blocked domains. |
| `outputRead` | `lib/spaces/spaces-api.ts` and `components/session/spaces/spaceFailureText.ts`: the pending, successful or failed result of `readSpaceSetup`, with its localized failure text. Defaults to pending. The caller owns aborting the read when the space, failed command or language changes and on close. |
| `blockedDomains` | `components/session/spaces/spaceNetwork.ts` and `lib/spaces/space-access.ts`: `setupBlockedDomainsOf` applied to a ready journal for the failed run. Defaults to no rows while the journal is unavailable or empty. |
| `domainAccess` | `components/session/spaces/spaceNetwork.ts`: `useOpenSpaceDomain`'s `opening`, `error` and `open`. Defaults to no in-flight request, no error and no action until the caller supplies one. The caller clears per-run state when the failed command changes and refreshes the entry after allowing a domain. |
| `closeSetupOutputDialog` | `lib/spaces/spaces-store.ts`: close action. With no callback the view does not change the caller's state. |
| `runSpaceAction` | `lib/spaces/space-repair.ts`: retry action, called with the space id and `setup` after closing. With no callback the view still requests close. |

`isMobile` defaults to the admitted `useUIStore` selector. Fixtures can override it.

## Needs from other units

`dialog/dialog.tsx` owns the desktop close button. A localized close label would let it match React in the Arabic fixture; the landed primitive uses its English label. Its modal traps Tab and restores focus on close. With auto-focus off, no action takes initial focus; React focuses its popup in that case.

The landed desktop dialog does not scroll its whole popup as React does. A short window with many blocked domains needs popup overflow support from the shared dialog.

`ScrollableOverlay` does not have `as` or `dir`. The unit uses a selectable text paragraph in the native scroller and applies left-to-right direction to its wrapper. The desktop description is provided through `accessibilityDescription` and takes no space.

## Cases

Only one dialog can be active per fixture. The React component reads global dialog and locale state, and both platforms put a modal in a window overlay. Each id in `space-setup-output.states.ts` is a fixture alias to capture one case at a time. The default capture is `space-setup-output`; use a 390 × 800 viewport for `space-setup-output-narrow`. Headless tests can also pass `case` to the default fixture.

The interaction lane uses the same case ids and `interactions.json`. The domain opening and error captures initiate an actual React button press with a held or failed mock request; the interaction lane separately drives the button from rest.
