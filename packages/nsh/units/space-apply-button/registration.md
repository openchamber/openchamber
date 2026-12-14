# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpaceApplyButtonFixture, SpaceApplyButtonOffFixture, SpaceApplyButtonVSCodeFixture } from "./fixtures/space-apply-button";

  ["space-apply-button", SpaceApplyButtonFixture],
  ["space-apply-button-feature-off", SpaceApplyButtonOffFixture],
  ["space-apply-button-vscode", SpaceApplyButtonVSCodeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpaceApplyButtonFixture, SpaceApplyButtonOffFixture, SpaceApplyButtonVSCodeFixture } from "./space-apply-button";

  ["space-apply-button", SpaceApplyButtonFixture],
  ["space-apply-button-feature-off", SpaceApplyButtonOffFixture],
  ["space-apply-button-vscode", SpaceApplyButtonVSCodeFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceApplyButton.tsx": {
      "module": "src/ui/space-apply-button.tsx",
      "exports": {
        "SpaceApplyButton": "SpaceApplyButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Space apply button | `packages/ui/src/components/session/spaces/SpaceApplyButton.tsx` | `src/ui/space-apply-button.tsx`: requests the apply dialog for the current space | The host supplies space eligibility, action status and the dialog action. Native tooltip limits are recorded in `units/space-apply-button/registration.md`. |
```

## Lifted props

| Prop | Source | Default |
|---|---|---|
| `spaceId` | `spaceIdOfLocation(directory)` in `lib/locations/location.ts` | No space ID; hide the button |
| `isSpaceApplicable` | `isSpaceApplicable` in `lib/spaces/space-repair.ts`, evaluated against the entry from `lib/spaces/spaces-store.ts` | No applicable entry; hide the button |
| `busy` | Running action selected from `lib/spaces/spaces-store.ts` for this space | No running action; leave the button enabled |
| `isVSCodeRuntime` | `isVSCodeRuntime()` in `lib/desktop.ts` | Native Shell; do not apply the VS Code exclusion |
| `openApplyDialog` | `openApplyDialog(spaceId)` in `lib/spaces/spaces-store.ts` | No dialog action connected |
| `compact` | `GitHeader`'s `data-git-header-compact` state and the `.space-apply__label` rule in `index.css` | Show the label |

The admitted `useUIStore` supplies `isolatedSpacesEnabled` directly. The two supplementary fixture registrations set the global feature and VS Code gates in isolation; the main fixture sets them for the enabled desktop case. All three use the French catalog so the label and tooltip also cover longer translated text.

## Needs from other units

- `action-toolbar` does not export `ButtonTooltip`. The port composes the landed `Tooltip` with `Button`, preserving the bottom placement and 6 pt offset.
- `Button` has no tooltip or accessibility-description prop to attach the hint to the actual focus stop. The wrapper can show it on hover, but the shared native tooltip does not promise to open for a focused descendant, and macOS tooltips do not open from keyboard focus. The button still shows its keyboard focus fill. NSH has no `tooltip` accessibility role.
- The shared `Tooltip` chooses long press by device idiom. It needs gesture-level touch/pen detection and a guarantee that a long press on a child button suppresses that child's activation. The native bubble itself cannot receive the pointer as React's bubble can.

`SpaceApplyButton` has no colocated React tests. The fixture verifies the resulting dialog request and the exact space ID; it does not mount the dialog unit or apply any changes.
