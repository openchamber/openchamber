# repository-binding-editors registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RepositoryBindingEditorsFixture } from "./fixtures/repository-binding-editors";
  ["repository-binding-editors", RepositoryBindingEditorsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RepositoryBindingEditorsFixture } from "./repository-binding-editors";
  ["repository-binding-editors", RepositoryBindingEditorsFixture],
```

## packages/nsh/ui-units.json

Written by hand: the codemod was not run (the port came first).

```json
    "components/sections/openchamber/RepositoryBindingEditors.tsx": {
      "module": "src/ui/repository-binding-editors.tsx",
      "exports": {
        "AdditionalRemoteGrants": "AdditionalRemoteGrants",
        "AuxiliaryBindingSettings": "AuxiliaryBindingSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| AdditionalRemoteGrants, AuxiliaryBindingSettings | `components/sections/openchamber/RepositoryBindingEditors.tsx` → `src/ui/repository-binding-editors.tsx` | The identity, remote and binding logic uses the shared `lib/source-control/identity`, `lib/source-control/types` and `lib/api/git-identity`; everything behind the runtime APIs and stores arrives as props (see registration.md). The saved auxiliary grant's binding-owner bookkeeping (`repositoryBindingOwner.captureMutation`, `setMutationResult`, `reconcile`) is the caller's `configureAuxiliaryBinding`, which throws on failure. The error lines are assertive live regions for React's `role="alert"`. The Select placeholders and items are the landed `Select`'s options. |
```

## Lifted props

Both components:

- `binding?`: `lib/source-control/repository-binding` `useRepositoryBinding(directory, sourceControl)` (`status`, `read`, `isCurrent`). Absent: no read, so the grants draw nothing and the hydration controls stay disabled.
- `gitIdentityProfiles?`, `globalGitIdentity?`: `stores/useGitIdentitiesStore`.
- `connectedAccountIds?`, `sourceControlIdentities?`, `refreshIdentityAccounts?`: `stores/useSourceControlAuthStore` (`useConnectedAccountIds`, `identities`, `refreshIdentityAccounts(sourceControl, profiles' accounts)`).
- `identityApplicability?`: `lib/source-control/applyIdentity`. Absent: every identity applies.

`AdditionalRemoteGrants`:

- `canConfigureTransportBinding?: boolean`: `useRuntimeAPIs().git.configureTransportBinding` exists. Absent: false, so nothing draws.
- `grantIdentityToRemote?`: `lib/source-control/applyIdentity` `grantIdentityToRemote(input, { git, sourceControl })`.

`AuxiliaryBindingSettings`:

- `recovery?`: `components/views/git/useGitOperationRecovery`.
- `repositoryAuthor?`: `stores/useGitStore` `useGitIdentity(directory)`.
- `loadIdentities?`: `useGitIdentitiesStore`'s `loadProfiles` and `loadGlobalIdentity`, called when the section opens.
- `auxiliaryGrantIntent?`: `lib/source-control/applyIdentity`.
- `configureAuxiliaryBinding?`: `git.configureAuxiliaryBinding` with the binding owner's mutation handling.
- `runCheckoutHydration?`: `lib/boundGitNetworkOperation` `runCheckoutHydration` (returns `"failed"` where React sets its error, for an error other than `GitOperationResultError`).

## Needs from other units

- `settings-section`: `SettingsControlGroup` (`title`, `description`, `className`, `contentClassName`, plus `testID`), `SettingsGroupTitle`, `SettingsStackedField` (`label`, `controlClassName`), `SETTINGS_FIELDS_STACK_CLASS`, `SETTINGS_HELPER_CLASS`.
- `git-header`: `IdentityDropdown` with React's props.
- `git-operation-status`: `GitOperationStatus` (`entry`, `onRefresh`, `onCancel`).

## React fixture

The reference page has no server, so `useRepositoryBinding` reads nothing: the grants draw nothing and the hydration section shows its closed title; `interactions.json` opens it (LTR and RTL) to its disabled controls.
