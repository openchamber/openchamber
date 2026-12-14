# git-header: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { GitHeaderFixture } from "./fixtures/git-header";
```

```tsx
  ["git-header", GitHeaderFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitHeaderFixture } from "./git-header";
```

```ts
  ["git-header", GitHeaderFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/GitHeader.tsx": {
      "module": "src/ui/git-header.tsx",
      "exports": {
        "IdentityDropdown": "IdentityDropdown",
        "GitHeader": "GitHeader"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "archive-stack",
  "briefcase",
  "code",
  "fingerprint",
  "graduation-cap",
  "heart",
  "home",
  "more-fill",
  "search-eye",
  "split-cells-horizontal",
  "user-3",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_archive_stack from "./archive-stack.svg";
import icon_briefcase from "./briefcase.svg";
import icon_code from "./code.svg";
import icon_fingerprint from "./fingerprint.svg";
import icon_graduation_cap from "./graduation-cap.svg";
import icon_heart from "./heart.svg";
import icon_home from "./home.svg";
import icon_more_fill from "./more-fill.svg";
import icon_search_eye from "./search-eye.svg";
import icon_split_cells_horizontal from "./split-cells-horizontal.svg";
import icon_user_3 from "./user-3.svg";
```

```ts
  "archive-stack": icon_archive_stack,
  "briefcase": icon_briefcase,
  "code": icon_code,
  "fingerprint": icon_fingerprint,
  "graduation-cap": icon_graduation_cap,
  "heart": icon_heart,
  "home": icon_home,
  "more-fill": icon_more_fill,
  "search-eye": icon_search_eye,
  "split-cells-horizontal": icon_split_cells_horizontal,
  "user-3": icon_user_3,
```

The SVG files for these names under `src/ui/icons/` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| git-header | `components/views/git/GitHeader.tsx` | `src/ui/git-header.tsx` | `useInContextPanelHeader` comes from the native `context-panel-header-slot` unit, so the panel-header layout shows where the context panel provides its header slot. Identity colors and the PR state color are token classes (`text-syntax-keyword`, `text-pr-open`, ...) instead of `var(--…)` styles. The repository link is computed with the admitted `repositoryLinkFromRemotes` from lifted identity and provider lists. Not ported: `useToolbarFit` / `useToolbarStep` (DOM measurement that folds the panel toolbar step by step; `reviewInMenu` stands for the one step that changes content), the `@container/git-header` query and the `git-header__*` / `git-identity-label` CSS hooks those steps target, `dir="ltr"` on the repository name as `writingDirection: "ltr"`. Opening the repository uses NSH's `openUrl` unless `onOpenExternalUrl` is given. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `deviceIsMobile` | `useDeviceInfo().isMobile` (`lib/device.ts`) | `false` |
| `choosesPushDestination` | `useIsContributorWorktree(directory)` (`hooks/useIsContributorWorktree.ts`) | `false` |
| `isolated` | `traitsOf(directory).isolated` (`lib/locations/traits.ts`) | `false`: sync actions shown |
| `sourceControlIdentities` | `useSourceControlAuthStore` `identities` (`stores/useSourceControlAuthStore.ts`) | none |
| `sourceControlProviders` | `useSourceControlProviders()` / the provider registry's descriptors (`lib/source-control/providers/registry.ts`), also behind `useSourceControlDescriptorOf` and `IdentityIcon`'s `byId` | none: `unknownProviderDescriptor` for every id, no repository link |
| `describeIdentityApplicability` (and `describeApplicability` on `IdentityDropdown`) | `describeIdentityApplicability(fit, t)` (`lib/source-control/applyIdentity.ts`) | empty text under an inapplicable identity |
| `reviewInMenu` | `useToolbarStep(panelToolbarRef, GIT_PANEL_REVIEW_MENU_STEP, …)` (`hooks/useToolbarStep.ts`) | `false` |
| `onOpenExternalUrl` | `openExternalUrl` (`lib/url.ts`) | NSH `openUrl` |

`triggerClassName` on `IdentityDropdown` is `triggerClass`.

## Needs from other units

- Not written yet, used with React's names and props (`className` as `class`): `git-branch-selector` (`BranchSelector`), `nested-repo-picker`, `worktree-branch-display`, `sync-actions`, `provider-icon`, `context-panel-header-slot` (`ContextPanelHeaderToolbar`), `space-apply-button`.
- `button`: no `style` and no `title`; colors are classes and tooltips sit on wrapping views.

## States neither fixture reaches

- The panel-header layout (`useInContextPanelHeader` true) reads the native `context-panel-header-slot` provider, which the context panel gives its single-surface header.
- `isolated` (`traitsOf(directory).isolated`) and `deviceIsMobile` with worktree mode need the locations registry and the device hook in React; they stay lifted props without fixture states.

Both fixtures register the same GitHub-like and GitLab-like provider descriptors (`GIT_HEADER_PROVIDERS` in the states file; React's provider registry store, NSH's `sourceControlProviders`), so the repository link, the PR label and the provider icon agree.

## Fixture states for the context panel, isolation and phones

- `git-header-panel` and `git-header-panel-worktree` render the header under a context-panel header slot: React through `ContextPanelHeaderSlotProvider` with a `div` (`<id>-slot`) that the toolbar portals into, NSH through `ContextPanelHeaderSlotProvider` with a slot signal drawn in a `View` of the same test id. The toolbar's controls land in that slot, the branch row stays in the header. React folds the review action into the menu when its toolbar measures too narrow; NSH takes that as `reviewInMenu`, so these states are 640 pt wide and neither side folds. The proof does not cover automatic folding.
- `git-header-isolated` uses a space directory (`/spaces/0123456789ab/…`), which React's `traitsOf(directory).isolated` reads and NSH receives as `isolated`: no sync actions.
- `git-header-mobile-worktree` and `git-header-mobile` are reachable only by the `state` parameter (NSH `host.params.state`, React `?state=` or `#`), which renders that frame alone. React's `useDeviceInfo` decides from the viewport and pointer, so the React fixture, for those states only, reports the frame's width as `innerWidth` and a coarse, hover-less pointer before the device module first reads them; NSH passes `deviceIsMobile`. A phone shows the branch selector even in a worktree.
- `SyncActions` and `WorktreeBranchDisplay` get the test ids `<id>-sync` and `<id>-worktree-branch` (NSH only).
