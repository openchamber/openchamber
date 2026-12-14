# Git branch selector registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { BranchSelectorFixture } from "./fixtures/git-branch-selector";
  ["git-branch-selector", BranchSelectorFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { BranchSelectorFixture } from "./git-branch-selector";
  ["git-branch-selector", BranchSelectorFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/BranchSelector.tsx": {
      "module": "src/ui/git-branch-selector.tsx",
      "exports": {
        "BranchSelector": "BranchSelector"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Git branch selector | `views/git/BranchSelector.tsx` | `src/ui/git-branch-selector.tsx` | The shared native Command owns its group metrics and separators; the create form stays above its scrolling rows. The mobile row accepts a plain count without the arrow or descriptive label. Divergence uses Git's translated sync-count notation because the React branch row has no translation key. |
```

## Lifted props

| Prop | React module | Default |
|---|---|---|
| `isMobile` | `@/lib/device`, `useDeviceInfo().isMobile` | Uses the native sheet on phones and the dropdown elsewhere. |
| `getRecentBranches` | `components/views/git/recentBranches.ts` | No persisted branch history. The current local branch still appears in Recent branches. |
| `rememberRecentBranch` | `components/views/git/recentBranches.ts` | No persistence. Pass both history callbacks to scope recent branches by runtime and directory. |
| `getGitUnpushedBranchCounts` | `@/lib/gitApi` | The current branch uses `currentBranchAhead`; other branches have no count. |

## Needs from other units

- `Command` accepts items and renderers. Exact parity needs a slot between search and list, inline list content containing controls, configurable section styling and separators that can be hidden when searching. The selector uses the available items API and places the warning and create form above the scrolling rows.
- `MobileSheetRow` accepts string metadata. Rendering React's arrow and count together with its unpushed-commit accessibility label requires JSX metadata.
- `DropdownMenu` does not expose `onOpenChangeComplete`. The native menu owns the popup's exit lifecycle.

## Fixture states

The default gallery uses Spanish and shows the desktop triggers, dropdowns and create states. Use the same `state` in the React fixture query or in NSH harness host parameters to show one English preview, including `diverged`, `long-menu`, `mobile`, and `mobile-empty`. The mobile states run separately because the React device mode is page-wide and the sheet covers the viewport.

The React fixture opens the real menu and drives the real fields. Gallery focus is suppressed so the programmatic opening and create-field focus of one preview cannot close a neighboring preview.
