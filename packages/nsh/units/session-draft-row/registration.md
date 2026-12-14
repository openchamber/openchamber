# session-draft-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionDraftRowFixture } from "./fixtures/session-draft-row";
```

```tsx
  ["session-draft-row", SessionDraftRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionDraftRowFixture } from "./session-draft-row";
```

```ts
  ["session-draft-row", SessionDraftRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/works/SessionDraftRow.tsx": {
      "module": "src/ui/session-draft-row.tsx",
      "exports": {
        "SessionDraftRow": "SessionDraftRow"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

```json
  "edit",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
import icon_edit from "./edit.svg";
```

```ts
  "attachment-2": icon_attachment_2,
  "edit": icon_edit,
```

### packages/nsh/DOCUMENTATION.md

```md
| Session draft row | `session/sidebar/works/SessionDraftRow.tsx` | `src/ui/session-draft-row.tsx`: the label (first non-empty line, else the attachment count), the tree's indent, the compact and detailed layouts (project in a mixed list, branch, attachment mark), selected as `oc-selected`, the discard button revealed on hover or focus within, or always with its larger box | `oc-actions-mask` (the label fading under the revealed discard button through a container query mask) is not ported: the button cross-fades over the label's end. `isRowBoxClick` reads the DOM: the row's press opens it and the controls inside take their own presses. The React `onKeyDown` Enter/Space on the open control is NSH's button press. `useZoneProjectNames` and `formatProjectLabel` are one-line reads of the admitted projects store and a trim, written in place since their modules are not shared |
```

## Lifted props

- `selected?: boolean`: `useSessionDraftRow(...).selected` (`components/session/sidebar/works/useSessionDraftRow.ts`: the session UI store's open work draft and `isChatCoveredByPage`).
- `onOpen?: () => void`: `useSessionDraftRow(...).open` (closes the main surfaces, navigates, opens the draft through `openSessionDraft`). On the phone the unit calls `setSessionSwitcherOpen(false)` on every open, with or without `onOpen`, as React's hook calls its `onNavigate`.
- `onDiscard?: () => void`: `useSessionDraftRow(...).discard` (the drafts store's final discard, clearing the composer draft).
- `branch?: string | null`: `useGitBranchLabel(directory)` (`stores/useGitStore.ts`), read only when `detailed`.

## Needs from other units

- `session-timeline-row-body` (`./session-timeline-row-body`): `TimelineProjectIcon` (`project`, `label`) and `TimelineProjectName` (`project`, `separated`) with React's props.

## Fixture notes

`useZoneProjectNames` reads the projects store for the whole page (more than one project names the project), so both fixtures hold two projects and the single-project look of a detailed mixed row (the project icon with its label, no name) is not a state.
