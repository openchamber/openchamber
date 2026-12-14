# space-access-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpaceAccessDialogFixture } from "./fixtures/space-access-dialog";
```

```tsx
  ["space-access-dialog", SpaceAccessDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpaceAccessDialogFixture } from "./space-access-dialog";
```

```ts
  ["space-access-dialog", SpaceAccessDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceAccessDialog.tsx": {
      "module": "src/ui/space-access-dialog.tsx",
      "exports": {
        "SpaceAccessDialog": "SpaceAccessDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "key",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

```ts
import icon_key from "./key.svg";
```

```ts
  "key": icon_key,
```

## packages/nsh/DOCUMENTATION.md

```md
| Space access dialog | `session/spaces/SpaceAccessDialog.tsx` | `src/ui/space-access-dialog.tsx`: the dialog (a sheet on a phone) for one isolated space: models with what each grant allows and Grant access, Change or Renew, the key choice and its error; the network allowlist with its domains and a domain to allow; blocked connections grouped by host and reason with their time and an Allow for a listed name; the stopped notice with Start; a space still being read, gone or failed to read | Every store, hook and `lib/spaces` helper it reads is a lifted prop (see the unit's `registration.md`); `80vh` is 80 % of `windowSize()`; `dir`-less text takes its direction from its first strong character. One fixture state: the dialog is a single global modal in React (`useSpacesStore` `accessDialog`), so the phone sheet and the stopped space are not in the fixture |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isMobile` | `useUIStore` `isMobile` |
| `target`, `entry`, `onClose` | `useSpacesStore` `accessDialog`, `journey.get(spaceId)`, `closeAccessDialog` (`lib/spaces/spaces-store.ts`, not admitted: its graph imports Capacitor) |
| `refreshJourney` | `refreshSpacesJourney()` then whether the space is in the journey |
| `failureText`, `failureOf` | `spaceFailureText(t, failure, params)` and `failureOfError` (`components/session/spaces/spaceFailureText.ts`, not admitted: no cases yet) |
| `hostLogins` | `useSpaceHostLogins(true)` |
| `providers` | `useSpaceModelProviders(entry.projectDirectory, loginOnly)`, with `loginOnly` from `SPACE_LOGIN_ONLY_PROVIDERS` and the host logins |
| `journal` | `useSpaceJournal(entry.id, running)` |
| `domains` | `useOpenSpaceDomain(entry.id)` |
| `startAction`, `canStart`, `onStart` | `useSpacesStore` `actions.get(spaceId)`, `spaceMenuActionsOf(journey.get(spaceId)).includes('start')`, `runSpaceAction(spaceId, 'start')` |
| `grantAccess` | `grantSpaceAccess` then `noteGrantGiven` and `refreshSpacesJourney` |
| `helpers` | `providerAccessOf`, `blockedAttemptsOf`, `isDomainName` (`lib/spaces/space-access.ts`), `providerGrantOf` (`lib/spaces/spaces-api.ts`), `usableHostLoginOf`, `defaultKeySource`, `isAccessChoiceComplete`, `modelGrantOf` (`spaceModelKeys.ts`); none of those modules is admitted (their graphs reach `lib/desktop.ts` or Capacitor); absent, no grant, no attempts and no domain is valid |

## Needs from other units

- `model-key-source`: `ModelKeySource` with React's props (`provider`, `login`, `choice`, `onChange`, `machine`).
