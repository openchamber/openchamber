# mobile-session-metadata registration

## packages/nsh/harness/Harness.tsx

```
import { MobileSessionMetadataButtonFixture } from "./fixtures/mobile-session-metadata";
  ["mobile-session-metadata", MobileSessionMetadataButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileSessionMetadataButtonFixture } from "./mobile-session-metadata";
  ["mobile-session-metadata", MobileSessionMetadataButtonFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_timer from "./timer.svg";
  "timer": icon_timer,
```

## packages/nsh/ui-units.json

```json
    "apps/MobileSessionMetadata.tsx": {
      "module": "src/ui/mobile-session-metadata.tsx",
      "exports": {
        "MobileSessionMetadataButton": "MobileSessionMetadataButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MobileSessionMetadataButton | `apps/MobileSessionMetadata.tsx` | `src/ui/mobile-session-metadata.tsx` | The trigger and context row draw the SVG gauge with Canvas. The panel uses a native overlay and scroll view, with the same phone inset, tablet anchoring, and enter/exit motion. Escape and pointer presses outside close it. The native overlay does not report wheel input outside the panel. Quota refreshing and logo preloading belong to the host that supplies the directory-scoped readings. |
```

## Lifted props

- `contextLimit`: the selected model's positive context limit resolved by React from the latest assistant message, saved session selection, or current configuration. Absent hides the context row.
- `contextFill`: the latest `findLatestContextFill` result from the session's messages. Absent with a known limit shows pending; a draft also shows pending.
- `usageGroups`: `useUsageProviderGroups(machine)`. Absent is an empty list.
- `isUsageLoading`, `isUsageStale`, `usageDisplayMode`, `resetDisplay`: `useQuotaScope` and `useQuotaStore` results for the active machine. Defaults are idle, current, used, and absolute.
- `isTabletLayout`: `useTabletLayout().enabled`. The native fallback uses the same 600-point short-side limit.
- `timeFormatPreference`: `useUIStore` preference, default automatic.
- `formatQuotaWindowValueLabel`, `formatQuotaResetLabel`, `formatQuotaResetRelative`: the host's quota formatters passed to `UsageProviderCards`.

## Needs from other units

- `usage-provider-cards`: `UsageProviderCards` plus its lifted label formatters and reset display.

The React reference uses actual quota and configuration stores with one scoped child store per fixture session. The fixtures accept `locale=ar` and `usageMode=remaining` and can render a single state for interactions. There are no React tests dedicated to this module. The native canvas shows gauge changes immediately; the React SVG interpolates its stroke and offset over 300 ms.

## Surfaces

Hosted mobile and Capacitor use the React component. Desktop and VS Code do not show this mobile header popover. This commit adds its Native Shell equivalent for the mobile header port.

