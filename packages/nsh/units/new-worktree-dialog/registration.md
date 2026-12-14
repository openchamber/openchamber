# new-worktree-dialog registration

### packages/nsh/harness/Harness.tsx

```tsx
import { NewWorktreeDialogFixture } from "./fixtures/new-worktree-dialog";
  ["new-worktree-dialog", NewWorktreeDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { NewWorktreeDialogFixture } from "./new-worktree-dialog";
  ["new-worktree-dialog", NewWorktreeDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/NewWorktreeDialog.tsx": {
      "module": "src/ui/new-worktree-dialog.tsx",
      "exports": {
        "NewWorktreeDialog": "NewWorktreeDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| New worktree dialog | `session/NewWorktreeDialog.tsx` | `src/ui/new-worktree-dialog.tsx`: branch and folder drafts, base selection, issue and change-request links, validation, contributor checkout trust, and mobile sheet | The host owns Git I/O, runtime authority, branch fetches, project setup commands, and attachment to the created draft. |
```

### packages/nsh/src/ui/icons/names.json

```json
  "github",
  "linear",
  "record-circle",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_github from "./github.svg";
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
  "github": icon_github,
  "linear": icon_linear,
  "record-circle": icon_record_circle,
```

## Lifted props

- `branches`, `branchesFetchedAt`, `isLoadingBranches` and `host.fetchBranches` carry the directory-scoped Git store branch state and its `fetchBranches` action. `rootBranch` is the result of `getRootBranch`. Only fetched branch lists may initialize the base selection. The default is an empty list and no live fetch.
- `repositoryContext`, `repositoryReady`, `repositoryDescriptor` and `descriptorOf` carry `useRepositoryReadContext`, `useRepositorySourceStatus`, `useRepositoryReferenceProvider` plus `useSourceControlProvider`, and `useSourceControlDescriptorOf`. `null` is pending and `"missing"` is settled without authority. Missing data defaults to the unknown provider descriptor and no available picker.
- `trackerSources` and `guestAttachItems` carry `useTrackerSources` and `useGuestAttachItems`. Their absent values are empty lists. `host.guestBranch` returns the prefix from `guestWorktreeBranch` for the picked issue or change request.
- `usesCreateCommand` is the boolean result of `getWorktreeCreateCommand` for the current project. `host.validate` uses `validateWorktreeCreate`. `host.create` resolves project setup with `resolveWorktreeSetupCommands` before calling `createWorktreeWithDefaults`. Keep the existing runtime scope and change-request verification. For a contributor fork, its `checkoutTrust` waits for bootstrap and inspects the exact checkout; `decide` uses that inspection's digest and originating runtime. The dialog cannot authorize checkout actions by itself.
- `host.attachGuest` uses the pending guest issue store. `host.attachReference` synchronously captures the opened draft's identity and runtime, then resolves composer references using the captured repository context or tracker API. It pushes results into that draft even if the selected draft later changes. Its first returned failure is shown by the dialog.
- `project` falls back to the active project from the shared projects store. The shared UI and session stores still supply mobile layout and existing worktree names.

## Dependencies

- `new-worktree-branch-picker` owns its query, focus and selection. Pass `testID` through to the trigger. Its search Enter handles branch selection and never reaches the worktree form.
- `settings-section` supplies the radio group and options. Pass `testID` through to each option. The linked item, provider icon, guest icon, guest attachment and reference picker use their original component contracts; `linked-item-open-control` needs a test ID for its link or button.

## Controls

- The start options preserve the existing selected and disabled semantics, with Enter or Space activating a focused choice. Link-source buttons are disabled outside the linked-item mode. Unlink clears the choice; external links and app links use the shared opener and confirmation.
- Branch search gets focus when its picker opens. Branch and folder inputs use native single-line submission. Enter in either field creates only while the form is valid and editable; native IME completion stays with the input. A blur schedules validation after 300 ms. Existing-branch mode disables the base picker and folder reset.
- Fetch branches keeps focus on its named button, disables while loading, and requests live branches. Reset re-enables folder synchronization. Cancel and Create are disabled while creation is pending. Escape and dismissal follow the shared dialog or mobile sheet.
- Desktop, web, VS Code, hosted mobile and Capacitor mobile keep their React entry points. The Native Shell entry point uses these same data contracts through its host.
