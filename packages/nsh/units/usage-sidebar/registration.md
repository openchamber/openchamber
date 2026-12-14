# usage-sidebar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageSidebarFixture } from "./fixtures/usage-sidebar";
  ["usage-sidebar", UsageSidebarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageSidebarFixture } from "./usage-sidebar";
  ["usage-sidebar", UsageSidebarFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/usage/UsageSidebar.tsx": {
      "module": "src/ui/usage-sidebar.tsx",
      "exports": {
        "UsageSidebar": "UsageSidebar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UsageSidebar | `components/sections/usage/UsageSidebar.tsx` → `src/ui/usage-sidebar.tsx` | The provider list defaults to the shared `QUOTA_PROVIDERS`; the quota store, the usage machine and the tone come as props (see registration.md). Display and reset choices save with `updateDesktopSettings` (shared); a failed save is dropped silently instead of a `console.warn`. The status dot's colors are theme classes for React's `var(--…)` styles. The refresh button's `title` tooltip is its accessibility label only. `empty:hidden` on the machine picker box has no counterpart (an empty box has no size). |
```

## Lifted props

- `providers?`, `results?`, `isLoading?`: `stores/useQuotaStore` `useQuotaProviders(machine)` and `useQuotaScope(machine, …)`. Absent: `QUOTA_PROVIDERS`, no results, not loading.
- `online?`: `./useUsageMachine` (`online`). Absent: true.
- `selectedProviderId?`, `onSelectProvider?`, `onRefresh?`, `displayMode?`, `onDisplayModeChange?`, `resetDisplay?`, `onResetDisplayChange?`: `useQuotaStore` (`selectedProviderId`, `setSelectedProvider`, `fetchAllQuotas(machine)`, `displayMode`, `setDisplayMode`, `resetDisplay`, `setResetDisplay`). `useQuotaAutoRefresh(online, true, machine)` is the caller's.
- `resolveUsageTone?`: `lib/quota` `resolveUsageTone`. Absent: safe.
- `vscodeRuntime?`: `lib/desktop` `isVSCodeRuntime()`. Absent: false.

## Needs from other units

- `settings-section`: `SETTINGS_SECTION_TITLE_CLASS` as an NSH class.
- `settings-target-picker`: `SettingsMachinePicker` (`area`).
- `quota-provider-logo`: `QuotaProviderLogo` (`providerId`, `className`).

## React fixture

The quota store is global in React: every state shows the built-in providers with no results and Codex selected; the states differ in size and direction. Provider rows are tagged in `QUOTA_PROVIDERS` order.
