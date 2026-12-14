# new-space-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NewSpaceDialogFixture } from "./fixtures/new-space-dialog";
```

```tsx
  ["new-space-dialog", NewSpaceDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NewSpaceDialogFixture } from "./new-space-dialog";
```

```ts
  ["new-space-dialog", NewSpaceDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/NewSpaceDialog.tsx": {
      "module": "src/ui/new-space-dialog.tsx",
      "exports": {
        "NewSpaceDialog": "NewSpaceDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
```

```ts
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```md
| New space dialog | `session/spaces/NewSpaceDialog.tsx` | `src/ui/new-space-dialog.tsx`: the dialog on desktop and `MobileOverlayPanel` on a phone (`useUIStore.isMobile`), name (generated slug), place (checking, failed, one place with its Docker version, several as radios, setup notice, keys-on-machine warning), code start (clean or with changes, the changed files shown and hidden), network (allowlist with domain chips added on comma or Return and removed by their button, open internet), models (checkbox per provider and its key source), the status line, Cancel and Create space with the chosen model moved to the composer | `md:grid-cols-2` is two flex columns (the dialog is always wider than `md`); `h-[min(30rem,85vh)]` is 480 pt; the domain field adds on a typed comma through `onChange` (NSH's `Input` has no `onKeyDown`) and has no `spellCheck`; the files list is a `ScrollableOverlay` of texts, not a `<ul>`. The React fixture shows one open dialog (dialogs are page-wide), so its variations are interactions |
```

## Lifted props

- `listSpacePlaces?` stands for `lib/spaces/spaces-api` (`listSpacePlaces`). Absent, no places (`place_missing`).
- `getGitStatus?` stands for `lib/gitApi` (`getGitStatus`). Absent, the changes are unknown.
- `listLocalDirectory?` defaults to `opencodeClient.listLocalDirectory` (`@/lib/opencode/client`, admitted); the prop lets a fixture answer it.
- `hostLogins?` and `providers?` stand for `components/session/spaces/spaceModelKeys` (`useSpaceHostLogins(open).logins`, `useSpaceModelProviders(path, loginOnly)`). Absent, no logins and no providers.
- `usableHostLoginOf?`, `defaultKeySource?`, `isAccessChoiceComplete?`, `modelGrantOf?` stand for the same module's functions. Absent: no usable login, the `env` source, every choice complete, no grants.
- `isDomainName?` stands for `lib/spaces/space-access`. Absent, no domain is accepted.
- `failureOfError?`, `spaceFailureText?` stand for `components/session/spaces/spaceFailureText`. Absent, the error's message.
- `resolveSpaceSetupPlan?` (`lib/spaces/space-setup`) and `startSpaceCreation?` (`lib/spaces/space-creation`). Absent, creating fails with an error the footer shows.
- `composerModelForSpaceAccess?` stands for `lib/spaces/space-model-offer`. Absent, the composer's model stays.

## Needs from other units

- `settings-section`: `SettingsRadioGroup` (`accessibilityLabel`, `testID`, children) and `SettingsRadioOption` (`ariaLabel`, `selected`, `onSelect`, `disabled`, `label`, `description` as text or element, `testID`) with React's look.
- `settings-info-hint`: `SettingsInfoHint` with text children and `testID`.
- `docker-setup-notice`: `DockerSetupNotice` (`place`, `onRecheck`, `withCheck`).
- `model-key-source`: `ModelKeySource` (`provider`, `login`, `choice`, `onChange`, `machine`).
- `checkbox`: the accessible `checked` state `"true"`/`"false"` the test reads.

Both fixtures select the `mobile`, `clean`, `missing`, or `multi` scenario through `host.params.state` / `?state=`. The React fixture writes the real mobile store and serves the same places and git status through the existing routes. The native creation test records the chosen place and network mode without starting a space.
