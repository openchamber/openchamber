# commands-sidebar registration

## packages/nsh/harness/Harness.tsx

```
import { CommandsSidebarFixture } from "./fixtures/commands-sidebar";
  ["commands-sidebar", CommandsSidebarFixture],
  ["commands-sidebar-empty", CommandsSidebarFixture],
  ["commands-sidebar-only-skills", CommandsSidebarFixture],
  ["commands-sidebar-builtin-only", CommandsSidebarFixture],
  ["commands-sidebar-custom-only", CommandsSidebarFixture],
  ["commands-sidebar-no-project", CommandsSidebarFixture],
  ["commands-sidebar-mobile", CommandsSidebarFixture],
  ["commands-sidebar-narrow", CommandsSidebarFixture],
  ["commands-sidebar-rtl", CommandsSidebarFixture],
  ["commands-sidebar-uk", CommandsSidebarFixture],
  ["commands-sidebar-pending", CommandsSidebarFixture],
  ["commands-sidebar-create-failed", CommandsSidebarFixture],
  ["commands-sidebar-delete-failed", CommandsSidebarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { CommandsSidebarFixture } from "./commands-sidebar";
  ["commands-sidebar", CommandsSidebarFixture],
  ["commands-sidebar-empty", CommandsSidebarFixture],
  ["commands-sidebar-only-skills", CommandsSidebarFixture],
  ["commands-sidebar-builtin-only", CommandsSidebarFixture],
  ["commands-sidebar-custom-only", CommandsSidebarFixture],
  ["commands-sidebar-no-project", CommandsSidebarFixture],
  ["commands-sidebar-mobile", CommandsSidebarFixture],
  ["commands-sidebar-narrow", CommandsSidebarFixture],
  ["commands-sidebar-rtl", CommandsSidebarFixture],
  ["commands-sidebar-uk", CommandsSidebarFixture],
  ["commands-sidebar-pending", CommandsSidebarFixture],
  ["commands-sidebar-create-failed", CommandsSidebarFixture],
  ["commands-sidebar-delete-failed", CommandsSidebarFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/sections/commands/CommandsSidebar.tsx": {
      "module": "src/ui/commands-sidebar.tsx",
      "exports": {
        "CommandsSidebar": "CommandsSidebar"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```
  "edit",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

## packages/nsh/DOCUMENTATION.md

```md
| Commands settings sidebar | `sections/commands/CommandsSidebar.tsx` | `src/ui/commands-sidebar.tsx`: directory-scoped load and command selection, skill deduplication, search, built-in and custom sections and actions, rename and delete/reset dialogs | The host supplies directory, commands and skills, store actions, built-in classification, mobile layout and the project selector's data. The rename success text uses the host's binding because the React version hardcodes it. |
```

## Lifted props

- `commands`, `skills`, `selectedCommandName`, `loadCommands`, `loadSkills`, `setSelectedCommand`, `setCommandDraft`, `createCommand`, `deleteCommand` represent the two directory-scoped stores.
- `settingsDirectory` is `useSettingsDirectory()` and is captured when a rename, reset or delete dialog opens. Successful rename does not change the selection of a different checkout.
- `isBuiltIn` supplies the store's name-based classification; `isMobile` supplies device detection without DOM.
- `projectSelectorProps` are the ported project selector's machine, project and checkout bindings.
- `renameSuccessMessage` reproduces the React success toast; without it the native unit uses the translated command-created message.

## Needs from other units

- `settings-project-selector` (`className`, `testID`, target and project selection).
- `settings-sidebar-search` (`value`, `onChange`, `testID`, and clear on Escape; `SettingsSidebarNoMatches query`).
- `settings-section` exports `SETTINGS_SECTION_TITLE_CLASS`.

## React test mapping

The adjacent `CommandsPage.test.tsx` tests the editor and its queued autosaves. The sidebar tests its part of Create: an unused draft name is selected and its full config is passed to the page without making a write. Additional tests exercise filter/clear, selecting a row, copy fidelity, context and touch menus, rename validation and exact write arguments, and pending, canceled and failed writes. Rename serializes confirmation while its create/remove operations run.
