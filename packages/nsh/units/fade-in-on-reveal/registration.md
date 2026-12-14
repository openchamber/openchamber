## `packages/nsh/harness/Harness.tsx`

```tsx
import { FadeInOnRevealFixture } from "./fixtures/fade-in-on-reveal";
  ["fade-in-on-reveal", FadeInOnRevealFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FadeInOnRevealFixture } from "./fade-in-on-reveal";
  ["fade-in-on-reveal", FadeInOnRevealFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/FadeInOnReveal.tsx": {
      "module": "src/ui/fade-in-on-reveal.tsx",
      "exports": {
        "FadeInDisabledProvider": "FadeInDisabledProvider",
        "FadeInOnReveal": "FadeInOnReveal"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Fade in on reveal | `chat/message/FadeInOnReveal.tsx` | `src/ui/fade-in-on-reveal.tsx`: mount-only reveal, scoped skip provider, reduced motion opt-in | Browser media and frame APIs use their native equivalents. Wrapper classes use the NSH utility resolver. There are no React module tests. |
```

## Lifted props

None. `className` is the original caller-supplied value. NSH composes it with the wrapper's utility classes locally.

## Verification

The layout fixtures capture the settled reveal. The headless clock test checks opacity before the scheduled frame and after the reveal settles. The unit exposes no input controls.
