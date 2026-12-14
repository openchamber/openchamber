# Source control binding settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RepositoryConfigurationDialogFixture } from "./fixtures/source-control-binding-settings";

  ["source-control-binding-settings", RepositoryConfigurationDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RepositoryConfigurationDialogFixture } from "./source-control-binding-settings";

  ["source-control-binding-settings", RepositoryConfigurationDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SourceControlBindingSettings.tsx": {
      "module": "src/ui/source-control-binding-settings.tsx",
      "exports": {
        "RepositoryConfigurationDialog": "RepositoryConfigurationDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Source control binding settings | `packages/ui/src/components/sections/openchamber/SourceControlBindingSettings.tsx` | `src/ui/source-control-binding-settings.tsx`: `RepositoryConfigurationDialog`, including Git Settings navigation and dismissal | NSH has no `@container` queries. The editor unit owns width-dependent layout, repository data, and editor loading and error states. The phone sheet uses the shared native dialog's fade and typography. |
```

## Lifted props

- `bottomSheet?: boolean` carries the presentation decision that React's `DialogContent` derives from `useDeviceInfo` and `useTabletLayout` in `@/lib/device`. When omitted, the dialog uses the centered presentation, the hooks' default before device information is available.
- The Git Settings action uses the admitted `@/stores/useUIStore` actions directly.

## Needs from other units

- `repository-binding-editors` supplies `AdditionalRemoteGrants` and `AuxiliaryBindingSettings`. Both take `directory` and `className`, with the latter applied to the section root for the top divider. These imports will resolve when that unit lands. It owns the editors' data, controls and operation states.
- The native caller of the mobile Changes surface passes `bottomSheet` for the phone layout, after excluding tablets.
- The landed `dialog` unit fades phone sheets and uses a 14 pt title and a 14/20 pt description. React slides sheets and uses a 13.5 pt title and a 12.5/18 pt description. The shared native sheet owns those values.

## Fixture states

Only one modal is active at a time because a modal captures focus and blocks the surface behind it. The default capture is `source-control-binding-settings-open`. To capture the other entries in `source-control-binding-settings.states.ts`, pass the state ID as `host.params.state` to NSH and as `?state=<id>` or `#<id>` to the React fixture. Use the viewport from the state for both lanes, including 390×480 for the narrow desktop and 390×700 for the phone sheet. The narrow desktop uses German to exercise description wrapping, and the RTL state loads Arabic. The React fixture selects its hosted surface before it mounts the dialog.

When the popup contains no text field, focus starts on the popup in React and on the modal layer in NSH. Tab enters at the hydration disclosure and then visits Git Settings, the footer Close, and the close icon. Shift+Tab goes to the last control from initial modal focus. Escape and a backdrop press dismiss the modal and give focus back to its opener. The fixtures start with no binding, so the hydration editor's retry action is disabled when expanded.
