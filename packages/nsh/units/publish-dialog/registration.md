# publish-dialog registration

The dialog is modal and always open, so each state is its own fixture unit: one `PublishDialogFixture` under every state id, picking its state from `host.params.unit` in NSH and from the page's `unit` query parameter in React.

## packages/nsh/harness/Harness.tsx

```
import { PublishDialogFixture } from "./fixtures/publish-dialog";
  ["publish-dialog", PublishDialogFixture],
  ["publish-dialog-single-remote", PublishDialogFixture],
  ["publish-dialog-choose-remote", PublishDialogFixture],
  ["publish-dialog-anonymous", PublishDialogFixture],
  ["publish-dialog-no-remotes", PublishDialogFixture],
  ["publish-dialog-sync", PublishDialogFixture],
  ["publish-dialog-sync-untracked", PublishDialogFixture],
  ["publish-dialog-sync-fetch-first", PublishDialogFixture],
  ["publish-dialog-long", PublishDialogFixture],
  ["publish-dialog-narrow", PublishDialogFixture],
  ["publish-dialog-rtl", PublishDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { PublishDialogFixture } from "./publish-dialog";
  ["publish-dialog", PublishDialogFixture],
  ["publish-dialog-single-remote", PublishDialogFixture],
  ["publish-dialog-choose-remote", PublishDialogFixture],
  ["publish-dialog-anonymous", PublishDialogFixture],
  ["publish-dialog-no-remotes", PublishDialogFixture],
  ["publish-dialog-sync", PublishDialogFixture],
  ["publish-dialog-sync-untracked", PublishDialogFixture],
  ["publish-dialog-sync-fetch-first", PublishDialogFixture],
  ["publish-dialog-long", PublishDialogFixture],
  ["publish-dialog-narrow", PublishDialogFixture],
  ["publish-dialog-rtl", PublishDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/PublishDialog.tsx": {
      "module": "src/ui/publish-dialog.tsx",
      "exports": {
        "PublishDialog": "PublishDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Publish dialog | `views/git/PublishDialog.tsx` | `src/ui/publish-dialog.tsx` on the ported dialog, select, input, button and `settings-section`: push and sync, the tracked or only remote preselected, the source branch cleared on a new pull remote, anonymous remotes disabled, "fetch first" and "no remote" notes, Return in the branch field publishes | The branch field's `<datalist>` is a list drawn over the dialog. `@container` on the popup is not ported. `role="status"` is a polite live region. The selects' triggers show the raw value, as Base UI's `Select.Value` without items does |
```

## Lifted props

None: `lib/source-control/types.ts` is admitted; `lib/boundGitNetworkOperation.ts` is imported for types only.

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsControlGroup` (`title`, `class`, `contentClassName`, `testID`), `SettingsStackedField` (`label`, `description`, `descriptionPlacement`, `controlClassName`), `SETTINGS_FIELDS_STACK_CLASS`, `SETTINGS_HELPER_CLASS`, as React exports them. The unit passes `testID` to `SettingsControlGroup`.

## Destination branch suggestions and tall content

- React offers the push remote's branches through `<datalist>` on the destination field; the browser draws that list outside the page. NSH draws it in an `Overlay` anchored to the field, so neither the footer nor the scrolling content covers or cuts it (`<id>-push-branch-suggestions`, rows `<id>-push-branch-suggestion-<branch>`, roles `listbox` and `option`): while the field has focus or is being typed in, it lists the branches that contain the typed text, case-insensitively, without the one already typed exactly, as Chromium filters a datalist. ArrowDown and ArrowUp move the highlight (through `keymap`: the input's `onKeyPress` does not report them), Return takes the highlighted branch instead of publishing, Escape closes the list (and not the dialog while the list is open), a press fills the field. The list is browser chrome on the React side, so no layout read has it; the behavior test holds it.
- React's dialog is `max-h-[85dvh] overflow-y-auto`. NSH caps the popup at 85% of `windowSize().height`, since a `85vh` class had no effect in the live app, and scrolls its header and form with the popup's padding in a `ScrollableOverlay` (`<id>-scroll`), so a tall dialog on a short window scrolls instead of running off screen.
