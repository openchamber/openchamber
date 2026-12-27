# add-catalog-dialog: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { AddCatalogDialogFixture } from "./fixtures/add-catalog-dialog";
```

```tsx
  ["add-catalog-dialog", AddCatalogDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AddCatalogDialogFixture } from "./add-catalog-dialog";
```

```ts
  ["add-catalog-dialog", AddCatalogDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/skills/catalog/AddCatalogDialog.tsx": {
      "module": "src/ui/add-catalog-dialog.tsx",
      "exports": {
        "AddCatalogDialog": "AddCatalogDialog"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "git-repository",
  "key",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_git_repository from "./git-repository.svg";
import icon_key from "./key.svg";
```

```ts
  "git-repository": icon_git_repository,
  "key": icon_key,
```

`src/ui/icons/git-repository.svg` and `key.svg` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| add-catalog-dialog | `components/sections/skills/catalog/AddCatalogDialog.tsx` | `src/ui/add-catalog-dialog.tsx` | Settings reads and writes, the catalog store's scan and reload, the identity lists and the runtime checks are lifted (below); the dialog's own logic (reset on open, label guessed from the source, duplicate check, scan request ids, save rules and every toast) is ported as React has it. The identity `Select` is NSH's options-based select with `renderOption` drawing React's icon and two-line rows. Not ported: the `<code>` span around `SKILL.md` in the description (`DialogDescription` takes one string; see Needs), the select's `portalToBody` (NSH popups are native overlays). The fixture opens one dialog per run, chosen by `host.params.state` (React: `?state=`), `catalog-edit` by default, since a modal covers the window. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `readCatalogs` | `readCatalogSettings(directory)` (`components/sections/skills/catalog/catalogSettings.ts`, with `SettingsDirectoryContext` from `hooks/useSettingsDirectory.ts`) | `null`: the catalogs are unknown and Add stays disabled, as after a failed read |
| `writeCatalogs` | `writeCatalogSettings(catalogs, directory)` (same module) | `{ ok: false }`: the save-failed toast |
| `loadIdentities` | `useGitIdentitiesStore.loadProfiles`, called on each open for this computer | nothing |
| `readRemoteIdentities` | `readRemoteCatalogIdentities(directory)`, called on each open for a remote location | no identities |
| `identities` | on this computer, `useGitIdentitiesStore` profiles that sign in on their own (`stores/useGitIdentitiesStore.ts`, `catalogSettings.ts`) | none |
| `knownIdentities` | the whole list the selected identity is looked up in on this computer (every profile) | `identities` |
| `remote` | `nodeIdOfLocation(directory)` (`lib/locations/location.ts`) | `false` |
| `isVSCodeRuntime` | `isVSCodeRuntime()` (`lib/desktop.ts`) | `false` |
| `descriptorOf` | `useSourceControlDescriptorOf()` (`lib/source-control/providers/registry.ts`) | `unknownProviderDescriptor` |
| `scanRepo`, `isScanning` | the skills catalog store's `scanRepo` and `isScanning` (`components/sections/skills/catalog/settingsCatalogStore.ts`) | a scan that fails (`{ ok: false }`: the scan-failed toast); not scanning |
| `onSaved` | `loadCatalog({ refresh: true })`, `loadSource(id, { refresh: true })`, `setSelectedSource(id)` of the same store | nothing |

`useUIStore` (admitted) opens Settings at Git identities from the private-repository toast, as in React.

## Needs from other units

- `dialog`: `DialogDescription` takes a string, so `SKILL.md` is plain text instead of React's `font-mono` code span.
- `settings-info-hint` and `provider-icon` (not written yet): used with React's props (`children`; `descriptor`, `className` as `class`).

## Identity menu width

React caps the menu with `max-w-80` on `SelectContent`. The NSH `Select` pins a `fitContent` popup with inline widths, which beat a class, so the dialog passes `fitMaxWidth={320}`: rows wrap inside it as in React.
