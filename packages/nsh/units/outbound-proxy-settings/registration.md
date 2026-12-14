# Outbound proxy settings

## packages/nsh/harness/Harness.tsx

```tsx
import { OutboundProxySettingsFixture } from "./fixtures/outbound-proxy-settings";
  ["outbound-proxy-settings", OutboundProxySettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OutboundProxySettingsFixture } from "./outbound-proxy-settings";
  ["outbound-proxy-settings", OutboundProxySettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/OutboundProxySettings.tsx": {
      "module": "src/ui/outbound-proxy-settings.tsx",
      "exports": {
        "OutboundProxySettings": "OutboundProxySettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Outbound proxy settings | `sections/openchamber/OutboundProxySettings.tsx` | `src/ui/outbound-proxy-settings.tsx` | The host supplies the settings hook result. Native Return and Save share one handler because NSH has no HTML forms. The status uses a live region and the input's accessibility description because NSH has no `status` role or DOM ID associations. |
```

## Lifted props

- `outboundProxySetting` is the result of `@/hooks/useOutboundProxySetting`, with `saved`, `draft`, `setDraft`, `loadFailed`, `saving` and `save`. Omit it for the initial loading state. The host owns fetching, runtime scoping, persistence and successful write normalization. Remount the setting when switching hosts, as React's Settings page does.
- `initialSubmitError` seeds the component's validation or save error. It defaults to no error. The React fixture reaches these states by submitting the real form against an intercepted settings endpoint.

## Needs from other units

- `settings-section` supplies `SettingsSection`, `SettingsFieldRow`, the `general.outbound-proxy` anchor, the wide pane layout and the info hint. Its hint trigger and popup need per-row test IDs before the shared interaction runner can target them. The behavior test targets the delegated hint by role and name.
- The landed `Input` wrapper does not forward the native field's `ref`, `keyboardType`, `maxLength`, `submitBehavior` or accessibility description. The port uses its `FIELD_SURFACE` and `FieldEdges` with the native input directly so label clicks, Return, URL keyboard and validation descriptions work.

## Availability

Web and Electron show the setting when the server reports support and enterprise policy permits it. VS Code, hosted mobile and Capacitor mobile do not show it. The native host supplies the same availability gate when it mounts this unit. The unit itself sends no requests and does not change server policy.

## Reference fixture

The React fixture mounts one row at a time because persistence shares its read cache across mounted sections. It starts the pending save last so that persistence does not merge it with the failed save or overlay its URL on later reads.

## Control behavior

- The LTR URL textbox takes focus from its label and submits on Return with focus retained while invalid or unchanged. The field edge brightens when focused and stays red with a validation error. Loading and saving disable editing. A validation or write error describes the textbox.
- Save is a button. It submits on click, Enter or Space, and keyboard focus adds the same hover overlay as React. Save is disabled while loading, saving or unchanged after trimming.
- More information is the row's shared button. Hover, keyboard focus or activation shows help. Escape and outside presses dismiss it.
