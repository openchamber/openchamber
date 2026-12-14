# directory-explorer-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DirectoryExplorerDialogFixture } from "./fixtures/directory-explorer-dialog";
```

```tsx
  ["directory-explorer-dialog", DirectoryExplorerDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DirectoryExplorerDialogFixture } from "./directory-explorer-dialog";
```

```ts
  ["directory-explorer-dialog", DirectoryExplorerDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/DirectoryExplorerDialog.tsx": {
      "module": "src/ui/directory-explorer-dialog.tsx",
      "exports": {
        "DirectoryExplorerDialog": "DirectoryExplorerDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Each line goes in sorted position:

```json
  "arrow-right",
  "checkbox",
  "checkbox-blank",
  "corner-down-left",
  "folder-6",
  "home",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_right from "./arrow-right.svg";
import icon_checkbox from "./checkbox.svg";
import icon_checkbox_blank from "./checkbox-blank.svg";
import icon_corner_down_left from "./corner-down-left.svg";
import icon_folder_6 from "./folder-6.svg";
import icon_home from "./home.svg";
```

```ts
  "arrow-right": icon_arrow_right,
  "checkbox": icon_checkbox,
  "checkbox-blank": icon_checkbox_blank,
  "corner-down-left": icon_corner_down_left,
  "folder-6": icon_folder_6,
  "home": icon_home,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| DirectoryExplorerDialog | `packages/ui/src/components/session/DirectoryExplorerDialog.tsx` | `src/ui/directory-explorer-dialog.tsx` | The base path input handles local key capture and restores focus at the end of the path when the place changes. The highlighted row scrolls into view from its laid-out box. The host provides filesystem permission, identity and clone operations. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `homeDirectory` | `useDirectoryStore((s) => s.homeDirectory)` (`stores/useDirectoryStore.ts`, not admitted) | `""` |
| `resolveFilesystemHome` | `runtimeFetch('/api/fs/home')` (`lib/runtime-fetch.ts`, not admitted), then `opencodeClient.getFilesystemHome()` | `opencodeClient.getFilesystemHome()`, React's fallback |
| `isMobile` | `useDeviceInfo().isMobile` (`lib/device.ts`, not admitted) | `false` |
| `vscodeRuntime` | `useRuntimeAPIs().runtime.isVSCode` (`hooks/useRuntimeAPIs.ts`, not admitted) | `false` |
| `openCodeProjects` | `useOpenCodeProjects(...)` (not admitted) | `[]`: no OpenCode place |
| `sourceControlIdentities`, `refreshAccounts`, `connectedAccountIds` | `useSourceControlAuthStore` `identities`, `refreshAll`, `useConnectedAccountIds()` (not admitted) | none, nothing, no account connected |
| `gitIdentities`, `loadGitIdentities` | `useGitIdentitiesStore` profiles, global identity, default id and its loaders (not admitted) | no identities |
| `existingRepository` | `useExistingRepositorySummary(targetPath, apis, enabled)` (not admitted) | `null` |
| `identityApplicability`, `applyIdentityToRepository` | `lib/source-control/applyIdentity.ts` (not admitted) | every identity applies; nothing is applied |
| `cloneRecovery`, `runGitClone` | `useGitOperationRecovery(...)` and `runGitClone` (`lib/boundGitNetworkOperation.ts`, not admitted) | cloning is blocked |
| `fileSystemAccess` | `useFileSystemAccess()` (`hooks/useFileSystemAccess.ts`, not admitted) | no folder picker button |
| `mobileAppActions` | `useMobileAppActions()` (`apps/mobileAppContext.tsx`) | `openContextSurface(path, 'git')` |
| `directoryPickerLabel` | `t(getDirectoryPickerLabelKey())` (`directoryExplorerLabels.ts`, not admitted) | `""` |
| `submitModifierLabel` | `formatShortcutForDisplay('mod')` (`lib/shortcuts`, not admitted) | `⌘` on macOS and iOS, `Ctrl` elsewhere |
| `compareDirectoryNames` | Host locale collation, when the JavaScript runtime's `localeCompare` differs from the browser | The native runtime's `localeCompare` |
| `formatPathForDisplay`, `formatDirectoryName` | `lib/utils.ts` (not admitted) | the path as is, its last segment |
| `formatProjectLabel` | `components/session/sidebar/utils.tsx` (a React module) | the label as is |

## Fixture

Both fixtures seed the same folders, existing project, symlink, loading and failure responses. The real React fixture also sets the runtime surface and supplies the OpenCode project and availability responses. Named frames cover desktop, mobile, VS Code, RTL with Arabic, narrow, and single-project selection. Interactions cover the home and clone places, path input, selecting a folder, showing hidden folders, retry, the OpenCode list and dismissing the dialog.

## Needs from other units

- `git-header`: `IdentityDropdown` with React's props (`triggerClass` for `triggerClassName`).
- `git-operation-status`: `GitOperationStatus` with `entry`, `onRefresh`, `onCancel`.
- `dialog`: `initialFocus={false}`; the unit passes `autoFocus={false}`.

## Remaining coverage

The filesystem permission grant, clone identity mismatch, clone progress and cancellation, and existing-repository identity application still need paired fixture states and behavior assertions. Direct caret selection and horizontal scroll require a real renderer to verify.
