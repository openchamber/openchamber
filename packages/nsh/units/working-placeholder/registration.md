## `packages/nsh/harness/Harness.tsx`

```tsx
import { WorkingPlaceholderFixture } from "./fixtures/working-placeholder";
  ["working-placeholder", WorkingPlaceholderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WorkingPlaceholderFixture } from "./working-placeholder";
  ["working-placeholder", WorkingPlaceholderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/WorkingPlaceholder.tsx": {
      "module": "src/ui/working-placeholder.tsx",
      "exports": {
        "WorkingPlaceholder": "WorkingPlaceholder"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Working placeholder | `chat/message/parts/WorkingPlaceholder.tsx` | `src/ui/working-placeholder.tsx`: status pacing, permission announcements, retry countdown and reset, and decorative `ProviderLogo`; both React provider-mark tests carry over | NSH has no `status` role or `data-waiting` attribute. The named live region preserves polite and assertive announcements. |
```

## Lifted props

- `thinkingPhrases`: localized `thinkingLine` results by status seed, from `lib/easter-eggs/lines` and `lib/easter-eggs/easterEggCopy` via `hooks/useAgentStatusLabel`. Retain entries for statuses still being displayed during the 1200 ms hold. A missing entry uses the regular translated thinking phrase.
- `customIcon`: resolved `IconName` from `useUIStore.customProviderIcons` and `lib/customProviderIcons`. An omitted icon leaves the normal logo lookup to `ProviderLogo`.
- `uploadedLogo`: resolved provider image state from `lib/customProviderLogos`, only when an upload is configured and supported. Omission represents no upload.
- `guestLogo`: resolved guest provider image state from `lib/guests/provider-logos`. Omission represents no guest logo.

## Needs from other units

The landed `ProviderLogo` accepts the lifted logo values and an explicit empty fallback. No changes are needed.
