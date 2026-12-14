## `packages/nsh/harness/Harness.tsx`

```tsx
import { FireworksProviderFixture } from "./fixtures/fireworks-context";
  ["fireworks-context", FireworksProviderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FireworksProviderFixture } from "./fireworks-context";
  ["fireworks-context", FireworksProviderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "contexts/FireworksContext.tsx": {
      "module": "src/ui/fireworks-context.tsx",
      "exports": {
        "FireworksProvider": "FireworksProvider"
      },
      "values": {
        "useFireworksCelebration": "useFireworksCelebration"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Fireworks context | `contexts/FireworksContext.tsx` | `src/ui/fireworks-context.tsx` | The host supplies the calendar's `celebration` result and viewport-relative burst origins. |
```

## Lifted props

- `celebration?: Celebration | null` carries `celebrationOf` from `@/lib/easter-eggs/calendar`. Omitting it uses the ordinary show for the requested kind. The provider reads the current value at each trigger.
- `triggerFireworks` keeps `kind`, `volleys` and `origin`. Native callers use the ported `burstOriginOf` to supply viewport-relative coordinates in `origin`; React computes those coordinates from an element in `@/components/ui/fireworksShows`.

The existing native `createFireworks` controller covers `@/hooks/useFireworks`, including timer replacement, explicit dismissal and cleanup. The context adds no layout box around its children. The animation uses the existing native canvas and has no controls or accessible content.

## Fixture coverage

The React fixture uses fixed dates when it calls the real context action, then pauses its CSS animations for layout capture. The reference stand requests reduced motion, so the fixture shows the real mounted overlay for the normal-motion states. The behavior test separately opens NSH with reduced motion and checks that no overlay is drawn.

There are no React test files for this context. The headless test covers pointer and keyboard activation through the children, the no-provider fallback, independent providers, disabled controls, reduced motion, the show duration and timer replacement. Particle positions are covered by the existing `fireworks` unit.
