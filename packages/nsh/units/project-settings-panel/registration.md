# project-settings-panel registration

## packages/nsh/harness/Harness.tsx

```
import { ProjectSettingsPanelFixture } from "./fixtures/project-settings-panel";
  ["project-settings-panel", ProjectSettingsPanelFixture],
  ["project-settings-panel-page-no-close", ProjectSettingsPanelFixture],
  ["project-settings-panel-dialog", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions-loading", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions-failed", ProjectSettingsPanelFixture],
  ["project-settings-panel-worktrees", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment-loading", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment-failed", ProjectSettingsPanelFixture],
  ["project-settings-panel-vscode", ProjectSettingsPanelFixture],
  ["project-settings-panel-narrow", ProjectSettingsPanelFixture],
  ["project-settings-panel-rtl", ProjectSettingsPanelFixture],
  ["project-settings-panel-uk", ProjectSettingsPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ProjectSettingsPanelFixture } from "./project-settings-panel";
  ["project-settings-panel", ProjectSettingsPanelFixture],
  ["project-settings-panel-page-no-close", ProjectSettingsPanelFixture],
  ["project-settings-panel-dialog", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions-loading", ProjectSettingsPanelFixture],
  ["project-settings-panel-actions-failed", ProjectSettingsPanelFixture],
  ["project-settings-panel-worktrees", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment-loading", ProjectSettingsPanelFixture],
  ["project-settings-panel-environment-failed", ProjectSettingsPanelFixture],
  ["project-settings-panel-vscode", ProjectSettingsPanelFixture],
  ["project-settings-panel-narrow", ProjectSettingsPanelFixture],
  ["project-settings-panel-rtl", ProjectSettingsPanelFixture],
  ["project-settings-panel-uk", ProjectSettingsPanelFixture],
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
    "components/sections/projects/ProjectSettingsPanel.tsx": {
      "module": "src/ui/project-settings-panel.tsx",
      "exports": {
        "ProjectSettingsPanel": "ProjectSettingsPanel"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Project settings panel | `sections/projects/ProjectSettingsPanel.tsx` | `src/ui/project-settings-panel.tsx`: the same controlled tabs in the settings page and dialog, optional close action and page save status, with Environment hidden and General selected for an Environment request in VS Code | The host supplies the identity form and its autosave binding, project setup reads and writes, tab anchor lookup, and runtime flag. The native dialog uses the window width for its responsive padding; the React first-child selector that suppresses the top divider in a dialog has no native equivalent and needs a child layout prop. |
```

## Lifted props

- `bindProjectIdentity(project, save)` combines `useProjectIdentityForm` and `useProjectIdentityAutoSave`. It receives the live project accessor and the same save callback as React. It returns a live form accessor. Without a binding the panel uses `src/ui/project-identity/bind.ts`: the identity form adapter and its autosave on one computed snapshot, with the projects store's icon calls and React's toasts. The save handler is captured when a save is queued, so a save queued before a project switch still goes to its own project.
- `setupState` comes from `useProjectSetup({ id, path })`. Absent, the setup sections show their unavailable state.
- `vscodeRuntime` stands for `isVSCodeRuntime()` and also feeds General's runtime branch.
- `settingsTabAnchors(tab)` stands for `projectSettingsTabAnchors`. The badge uses the same anchors when supplied.
- `identityIcons`, `setupWrites`, `checkIsGitRepository`, `saveWorktreeSetupWaitEnabled`, `environmentApi`, and `enterpriseMode` are the child ports' lifted props. The panel forwards them to the owner of each control.

## Needs from other units

- `settings-page-layout`: `title`, `headerEnd`, `showSaveStatus`, and `outerClass`.
- `settings-section`: `SettingsNewBadge` with `items`, using the same Settings availability context.
- The header and four tab units take the same `form`, `projectRef`, `setupState`, and `onOpenWorktrees` values as React. The first settings section in the dialog needs a way to suppress its divider and top padding, currently a React descendant selector.

## React test mapping

No test targets `ProjectSettingsPanel` directly. `ProjectsPage.test.tsx` covers the page's close confirmation and cross-project setup mutation. This panel forwards the close request once; the page owns confirmation and removal. The Worktrees tab owns commands and cross-project writes. The panel tests cover routing, visibility, selection, and the current project's identity save callback.
