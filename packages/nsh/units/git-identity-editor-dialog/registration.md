# git-identity-editor-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GitIdentityEditorDialogFixture } from "./fixtures/git-identity-editor-dialog";
  ["git-identity-editor-dialog", GitIdentityEditorDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitIdentityEditorDialogFixture } from "./git-identity-editor-dialog";
  ["git-identity-editor-dialog", GitIdentityEditorDialogFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "briefcase",
  "code",
  "computer",
  "graduation-cap",
  "home",
  "lock",
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_briefcase from "./briefcase.svg";
import icon_code from "./code.svg";
import icon_computer from "./computer.svg";
import icon_graduation_cap from "./graduation-cap.svg";
import icon_home from "./home.svg";
import icon_lock from "./lock.svg";
import icon_user_3 from "./user-3.svg";
  "briefcase": icon_briefcase,
  "code": icon_code,
  "computer": icon_computer,
  "graduation-cap": icon_graduation_cap,
  "home": icon_home,
  "lock": icon_lock,
  "user-3": icon_user_3,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/git-identities/GitIdentityEditorDialog.tsx": {
      "module": "src/ui/git-identity-editor-dialog.tsx",
      "exports": {
        "GitIdentityEditorDialog": "GitIdentityEditorDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| GitIdentityEditorDialog | `components/sections/git-identities/GitIdentityEditorDialog.tsx` → `src/ui/git-identity-editor-dialog.tsx` | The `@container`/`@md:` rows are always the wide layout (label column `w-32`, the dialog is `max-w-xl`); a narrow dialog does not stack them. `max-h-[85vh] overflow-y-auto` is left to the landed `DialogContent`. The disabled passphrase field is a plain disabled `Input` (no `type="password"` in NSH). The profile colors are theme classes (`bg-syntax-keyword`, `text-status-error`, ...) for React's `var(--…)` styles. Buttons' `title` is a tooltip on the color and icon choices only; the appearance button's is its accessibility label. `console.error` on a failed save or delete is dropped; the toast stays. `required`/`readOnly` on the global identity's fields are `disabled`, as React also sets. |
```

## Lifted props

- `getProfileById?`, `createProfile?`, `updateProfile?`, `deleteProfile?`: `stores/useGitIdentitiesStore`. Absent: nothing loads, and Save or Delete reports the failure toast.
- `accountOptions?: readonly GitIdentityAccountOption[]`: built in React from `stores/useSourceControlAuthStore` (`identities`, `entries`), `lib/source-control/providers/registry` (`useSourceControlDescriptorOf`) and `buildManagedAccountOptions` (`lib/source-control/identity`, shared, used by the caller). Absent: only "No account" (and the opened identity's stored account).
- `refreshAccounts?: () => void`: `useSourceControlAuthStore`'s `refreshAll(sourceControl)` with `useRuntimeAPIs().sourceControl`, called when the dialog opens for a non-global identity.
- `providers?: readonly SourceControlProviderDescriptor[]`: `useSourceControlProviders()` (`lib/source-control/providers/registry`), the provider icons among the icon choices. Absent: the five built-in icons only.

## Needs from other units

- `settings-section`: `SettingsChipGroup` (`value`, `aria-label`, `onChange`, `options` with `label` elements and `tooltip`) and `SettingsStackedField` (`label`, `info`, `children`) with React's props plus `testID`, and `SETTINGS_FIELD_LABEL_CLASS` / `SETTINGS_HELPER_CLASS` as NSH classes.
- `settings-info-hint`: `SettingsInfoHint` with `contentClassName` and text children.
- `managed-ssh-credentials`: `ManagedSshCredentials` with `selection`.
- `provider-icon`: `ProviderIcon` with `descriptor` and `className`.
- `input`: a password type for the disabled passphrase field.

## React fixture

Each state is a trigger button that opens its dialog (interactions open them; a dialog is modal, so none starts open). The fixture puts the profiles into `useGitIdentitiesStore`, gives `RuntimeAPIContext` web APIs whose source-control calls never settle (the reference page has no server), moves each opened dialog portal under the fixture root marked with the trigger that opened it (`AdoptDialogs`), and tags its parts by their labels with `Tagger`.

Both fixtures persist edits locally. The fixture shortcut `mod+shift+y` replaces the backing account while an editor is open without changing its draft. `GitIdentityEditorDialog.test.tsx` maps to the native assertions that reopening keeps the saved name on a second save and that a store update leaves the original account in the saved draft.
