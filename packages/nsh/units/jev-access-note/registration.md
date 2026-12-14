## `packages/nsh/harness/Harness.tsx`

```tsx
import { JevAccessNoteFixture } from "./fixtures/jev-access-note";
  ["jev-access-note", JevAccessNoteFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { JevAccessNoteFixture } from "./jev-access-note";
  ["jev-access-note", JevAccessNoteFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/classification/JevAccessNote.tsx": {
      "module": "src/ui/jev-access-note.tsx",
      "exports": {
        "SETTINGS_LINK_CLASS": "SETTINGS_LINK_CLASS",
        "SettingsInlineLink": "SettingsInlineLink",
        "JevAccessNote": "JevAccessNote"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Jev access note | `components/sections/classification/JevAccessNote.tsx` | `src/ui/jev-access-note.tsx`: `JevAccessNote` and `SettingsInlineLink` | The caller supplies routing availability, the resolved provider name, enterprise policy and Settings navigation. Native buttons have no HTML form type. |
```

## Lifted props

| Prop | Source | When omitted |
|---|---|---|
| `available` | `@/stores/useRoutingStore`, `state.available` | The note is hidden. |
| `jevAvailable` | `@/stores/useRoutingStore`, `state.jevAvailable` | Jev is unavailable. |
| `enterpriseMode` | `@/stores/useEnterprisePolicyStore`, `useEnterpriseMode()` | Enterprise mode is off. |
| `sourceName` | `@/components/sections/classification/classifierSources`, `useClassifierSourceName(effective)` | The note uses the missing-provider message. If Jev is available, the button still says "Classification providers". |
| `openClassificationProviders` | `@/components/sections/classification/classifierSources`, `openClassificationProviders()` | The button has no navigation destination. The host supplies the jump to `providers` / `providers.classification` and requests the Classification tab. |

## Needs from other units

`settings-section` exports `SETTINGS_HELPER_CLASS` from `src/ui/settings-section.tsx`.

## Reference fixture

The routing and policy stores are singletons. The fixture renders the real note against each store snapshot with React's server renderer and restores the snapshot after each render. The browser's own buttons handle focus, hover, Enter and Space. The fixture routes their clicks to the real Settings jump action and exposes a marker when both parts of the jump are present in the UI store. The standalone button runs its React handler directly.

`SettingsInlineLink` has no disabled prop. The unavailable and enterprise-blocked states have no button or keyboard stop.
