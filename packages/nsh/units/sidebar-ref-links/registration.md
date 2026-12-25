# Sidebar reference links

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SidebarRefLinksFixture } from "./fixtures/sidebar-ref-links";
  ["sidebar-ref-links", SidebarRefLinksFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SidebarRefLinksFixture } from "./sidebar-ref-links";
  ["sidebar-ref-links", SidebarRefLinksFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/sessions/SidebarRefLinks.tsx": {
      "module": "src/ui/sidebar-ref-links.tsx",
      "exports": {
        "SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS": "SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS",
        "SidebarRefLinks": "SidebarRefLinks"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "linear",
  "record-circle",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
  "linear": icon_linear,
  "record-circle": icon_record_circle,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Sidebar reference links | `packages/ui/src/components/session/sidebar/sessions/SidebarRefLinks.tsx` | `src/ui/sidebar-ref-links.tsx`: reference and status, optional repository and title, native press, keyboard focus and disabled rows | Tracker routing comes from the caller. Native presses do not bubble as DOM clicks do, and NSH has no per-event `stopPropagation` for ancestor key listeners or pointer-down observers. |
```

## Lifted props

- `openTrackerItem`: callback from `components/sourceBoard/openTrackerItem.ts`. It receives the URL, directory and normalized modifier flags. Without it the native shell opens valid HTTP and HTTPS links externally. The host callback owns in-app tracker routing, guest routing and app-link confirmation.

## Repository of a link

Each row runs `components/sourceBoard/useOutsideRepository.ts` through `useHook` while it is mounted, so a tooltip looks for the repository only once it is open, as in React. The hook needs the runtime APIs: a fixture or test that mounts a row calls `bridgeRuntimeAPIs()` first.

## Native behavior

| Gesture | Result |
|---|---|
| Click or tap an enabled row | Opens the reference once; the surrounding row gets no press. |
| Tab, then Enter or Space | Tab skips disabled rows. The focused button shows the keyboard focus fill and opens the reference once when activated. |
| Hover on a device with a mouse | Underlines the heading only. Disabled rows and optional titles stay plain. |
| Press a row without a URL | No activation. The button keeps its visible accessible name and is reported as disabled. |

The component exports the close delay for tooltip consumers. It does not manage a tooltip of its own. Native press dispatch replaces the DOM click boundary; ancestor raw keyboard or pointer observers have no per-event cancellation API in NSH. Title padding follows the first strong letter, as with React's `dir="auto"`; text aligns with the surrounding UI.
