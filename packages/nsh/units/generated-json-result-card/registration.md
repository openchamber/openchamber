## `packages/nsh/harness/Harness.tsx`

```tsx
import { GeneratedJsonResultCardFixture } from "./fixtures/generated-json-result-card";
  ["generated-json-result-card", GeneratedJsonResultCardFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GeneratedJsonResultCardFixture } from "./fixtures/generated-json-result-card";
  ["generated-json-result-card", GeneratedJsonResultCardFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/GeneratedJsonResultCard.tsx": {
      "module": "src/ui/generated-json-result-card.tsx",
      "exports": {
        "GeneratedJsonResultCard": "GeneratedJsonResultCard"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Generated JSON result card | `packages/ui/src/components/chat/message/parts/GeneratedJsonResultCard.tsx` | `src/ui/generated-json-result-card.tsx` | NSH has no DOM `data-component` marker or `listitem` role. The caller supplies repository terminology until the React hooks are shared. Clipboard writes use the NSH host; on hosts that report only that a write was requested, the card shows the copied feedback once the host accepts the request. |
```

## Lifted props

- `changeRequestTerm`: the result of `useChangeRequestTerm` from `@/lib/source-control/providers/registry`, with the provider selected by `@/components/references/referenceSources` using the directory from `@/hooks/useEffectiveDirectory`. Defaults to `pullRequest`, the registry's unknown-provider term.
- `copyTextToClipboard`: the write operation from `@/lib/clipboard`. Defaults to the NSH clipboard, with the same success or failure feedback.

## Fixture coverage

The card has no disabled or loading UI. A refused write keeps the copy button enabled with its original label. Hover, keyboard focus, copied feedback and its expiry are reached through `interactions.json`; the fixtures play the real control for these states.

The React component has no tests of its own. The separate `generatedJsonResult.test.ts` cases belong to the already shared parser.
