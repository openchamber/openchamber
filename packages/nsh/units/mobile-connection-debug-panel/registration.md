# Mobile connection debug panel

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileConnectionDebugPanelFixture } from "./fixtures/mobile-connection-debug-panel";
  ["mobile-connection-debug-panel", MobileConnectionDebugPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileConnectionDebugPanelFixture } from "./mobile-connection-debug-panel";
  ["mobile-connection-debug-panel", MobileConnectionDebugPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileConnectionDebugPanel.tsx": {
      "module": "src/ui/mobile-connection-debug-panel.tsx",
      "exports": {
        "MobileConnectionDebugPanel": "MobileConnectionDebugPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Mobile connection debug panel | `packages/ui/src/apps/MobileConnectionDebugPanel.tsx` | `src/ui/mobile-connection-debug-panel.tsx` | The shell supplies the formatted diagnostics. Clipboard and safe-area handling use native APIs. There are no colocated React tests. |
```

## Lifted props

- `entries` supplies the formatted lines from `apps/mobileConnectionDebug.ts` and is read on mount. Without a source, the log is empty and Copy is disabled.
- `getDebugText` stands for `getMobileConnectDebugText` in `apps/mobileConnectionDebug.ts`. It can read a newer log at the time of copying. If omitted, Copy joins the current `entries` prop.
- `copyTextToClipboard` stands for `lib/clipboard.ts`. It reports success or failure and defaults to the native clipboard.
- `safeAreaInsets` overrides the top and bottom padding set by the React CSS variables. It defaults to NSH's contextual insets.

The React fixture seeds the existing in-memory log, which exposes only append and snapshot functions. It captures the actual buffer during one append and restores `Array.prototype.push` immediately, then replaces and restores log entries within the fixture. The fixture supplies French from the real dictionary and replaces browser clipboard I/O to make success and refusal deterministic. The copied state is reached through the actual Copy button in the interaction file.

## Needs from other units

`ScrollableOverlay` has no option to pin the visible thumb to the physical right in RTL. The panel uses the shared native scroller, whose thumb follows the logical end. The icon names and theme tokens are already registered.
