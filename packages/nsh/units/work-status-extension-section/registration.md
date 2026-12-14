# work-status-extension-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusExtensionSectionFixture } from "./fixtures/work-status-extension-section";
```

```tsx
  ["work-status-extension-section", WorkStatusExtensionSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusExtensionSectionFixture } from "./work-status-extension-section";
```

```ts
  ["work-status-extension-section", WorkStatusExtensionSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusExtensionSection.tsx": {
      "module": "src/ui/work-status-extension-section.tsx",
      "exports": {
        "WorkStatusExtensionSection": "WorkStatusExtensionSection"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons (the guest's icon goes through `GuestIcon`).

## packages/nsh/DOCUMENTATION.md

```md
| Work status extension section | `chat/work-status/WorkStatusExtensionSection.tsx` | `src/ui/work-status-extension-section.tsx`: collapsible extension status, project visibility, source summary and actions, remembered frame height, translated error fallback | Presence, touch layout, the authenticated icon URL and the service result are lifted props. `PluginPane` owns frame lifecycle; NSH does not split the bundle. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `onPresence?: (id, present) => void` | `PresenceContext` of `components/chat/work-status/presenceContext.ts` (`useReportWorkStatusPresence`) |
| `guestIconSrc?: string` | Result of `guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset)`. Without a URL, `GuestIcon` draws the resolved manifest symbol or React's `apps` fallback. |
| `touch?: boolean` | `WorkStatusTouchContext`; defaults to desktop layout and goes to the disclosure, header controls and source body. |
| `guestView?: { view, failure, postAction, refresh, openUrl }` | `GuestStatusViewBody`'s lifted service state and callbacks, scoped by the caller to the guest installation, source, directory and session. Without a result or failure the body draws the reading state. |

Only source sections key their content by installation, source, directory and session. Frame sections keep their body across directory changes so `PluginPane` can retire the old controls without replacing the frame. Folding drops the body; the section keeps the last summary reported while expanded.

## Needs from other units

- `work-status-primitives`: `WorkStatusCollapsibleSection` with React's props and optional `touch`. `testID` marks the section and `${testID}-toggle` marks its named button. The button stays focused on Space/Enter and exposes the folded summary as its description, separate from its name. The desktop chevron replaces the folded icon only on hover or keyboard-visible focus.
- `status-header-controls`: `StatusHeaderControls` with React's `controls`, `layout`, `onActivate(id, value?)` and optional `touch`. `testID` marks the group; `${testID}-${control.id}` marks each button, including disabled buttons. A select's popup uses `${testID}-${control.id}-menu` and radio options use `${testID}-${control.id}-${value}`. The shared menu owns opening, arrow navigation and returning focus on Escape.
- `guest-rail-icon`: `GuestIcon` with `icon`, `iconSrc` and `class`; package SVGs keep React's fallback symbol while unavailable.
- `plugin-pane`: `PluginPane` with React's `mode`, `surface="status"`, `item`, `onResize`, `statusDirectory` and `onStatusControls`. Before the catalog is available the child draws nothing inside the height reserved by the section. Live resize requests, project changes while the frame is open, guest subscriptions and storage, and popover focus, dismissal and authorization require the real frame bridge. The fixture does not replace it with a fake component.
- `work-status-guest-view`: `GuestStatusViewBody` with lifted `view`, `failure`, `postAction`, `refresh`, `openUrl` and `touch`. It calls `onSummary` on a successful view, including `undefined` to clear a previous summary, and withdraws `onStatusControls` when unmounted. Polling and cancellation of in-flight service requests belong to the service adapter.

## Fixture notes

The fixtures share the state matrix. The React fixture sets saved expansion and catalog state before mounting, supplies the real presence, theme, touch and sync contexts, and answers service requests at the fetch boundary. The NSH fixture supplies the same service results by props. Both pause the waiting dots for a stable reading state. The behavior test requires every expected visible section, disclosure and body on both sides. Only the two missing-directory cases have no section.

React test coverage: the status-frame case checks the section's height bounds and folded/reopened body; guest bridge assertions remain with `plugin-pane`. The source-summary case checks the summary value, exact refresh payload, disabled state through a locale change, late and empty results, and directory/session reset. The project-required case checks `null` and `""` plus the exact false presence callback.
