## `packages/nsh/harness/Harness.tsx`

```tsx
import { CommitDrillHeaderFixture } from "./fixtures/commit-drill-header";
  ["commit-drill-header", CommitDrillHeaderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { CommitDrillHeaderFixture } from "./commit-drill-header";
  ["commit-drill-header", CommitDrillHeaderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/CommitDrillHeader.tsx": {
      "module": "src/ui/commit-drill-header.tsx",
      "exports": {
        "CommitDrillHeader": "CommitDrillHeader"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Commit drill header | `components/views/git/CommitDrillHeader.tsx` | `src/ui/commit-drill-header.tsx`: commit or SHA-only heading, author, copy and delegated back and commit actions | The browser's native `title` hint for Copy SHA uses the native hover tooltip and accessible description. There are no colocated React tests. |
```

## Lifted props

None. React already receives `actions` from `useCommitActions.tsx`, and `onCopyHash` and `onBack` from its caller. The native header accepts the same inputs and imports the controller only as a type.

## Needs from other units

- `git-drill-header` renders `GitDrillHeader` with React's `meta` and `actions` slots, forwards `testID` to the root, and assigns `${testID}-back` and `${testID}-back-tooltip` to the back button and tooltip. The back button takes focus when `focusOnMount` is true and acknowledges it with `onFocused`.
- `commit-list-panel` exports `CommitActionsDropdown` with React's `entry` and `actions` props. Given a `testID` prefix, the fixture expects `${testID}-trigger`, `${testID}-tooltip`, `${testID}-menu`, the rows `${testID}-menu-{copy-sha,checkout,create-branch,cherry-pick,revert,reset}`, and `${testID}-menu-sub-reset-{soft,mixed,hard}` for the reset submenu's rows. The trigger retains keyboard focus on Escape.

## Interaction coverage

Back and Copy SHA are enabled buttons. Back takes the drill's requested focus and activates with a press or Enter. Tab moves from Back to the short SHA, then to More when the commit is loaded. Space activates the SHA button. The SHA is the accessible name and the translated copy hint is its description. It brightens on hover and takes the shared keyboard-visible focus fill.

Back and More expose their translated tooltips on hover. The real More trigger owns opening, selection, and dismissal. The open, read-only, busy and reset states are reached by replaying the fixture interactions. Busy disables mutation items, including the reset submenu trigger, and leaves both copy paths available. The trigger and its rows use the translated menu names.
