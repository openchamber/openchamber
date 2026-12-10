import type { ShortcutSection } from "./help-dialog";

export const helpShortcutSections: ShortcutSection[] = [
  {
    "title": "Navigation & commands",
    "column": "left",
    "items": [
      {
        "icon": "command",
        "label": "Open command palette",
        "keys": [
          "⌘ + P"
        ]
      },
      {
        "icon": "question",
        "label": "Show keyboard shortcuts (this dialog)",
        "keys": [
          "⌘ + K, H"
        ]
      },
      {
        "icon": "layout-left",
        "label": "Toggle session sidebar",
        "keys": [
          "⌘ + B"
        ]
      },
      {
        "icon": "add",
        "label": "Add selection to chat",
        "keys": [
          "⌘ + L"
        ]
      },
      {
        "icon": "ai-agent",
        "label": "Cycle agent (chat input)",
        "keys": [
          "Tab"
        ]
      },
      {
        "icon": "history",
        "label": "Search prompt history (chat input)",
        "keys": [
          "⌘ + ↑"
        ]
      },
      {
        "icon": "ai-generate-2",
        "label": "Open model selector",
        "keys": [
          "⌘ + ⇧ + M"
        ]
      },
      {
        "icon": "ai-generate-2",
        "label": "Navigate models (in picker)",
        "keys": [
          "↑↓"
        ]
      },
      {
        "icon": "brain-ai-3",
        "label": "Adjust thinking mode (in picker, when supported)",
        "keys": [
          "←→"
        ]
      },
      {
        "icon": "brain-ai-3",
        "label": "Cycle thinking variant (global shortcut)",
        "keys": [
          "⌘ + ⇧ + T"
        ]
      }
    ]
  },
  {
    "title": "Interface",
    "column": "left",
    "items": [
      {
        "icon": "palette",
        "label": "Cycle theme (Light → Dark → System)",
        "keys": [
          "⌘ + K, C"
        ]
      },
      {
        "icon": "stack",
        "label": "Toggle services menu",
        "keys": [
          "⌘ + K, I"
        ]
      },
      {
        "icon": "git-pull-request",
        "label": "Show or hide the issues and PRs board",
        "keys": [
          "⌘ + K, B"
        ]
      },
      {
        "icon": "play",
        "label": "Run or stop a project action",
        "keys": [
          "⌘ + ⌥ + R"
        ]
      },
      {
        "icon": "settings-3",
        "label": "Open settings",
        "keys": [
          "⌘ + ,"
        ]
      }
    ]
  },
  {
    "title": "Session management",
    "column": "right",
    "items": [
      {
        "icon": "add",
        "label": "Create new session",
        "keys": [
          "⌘ + N"
        ]
      },
      {
        "icon": "git-branch",
        "label": "Create new worktree draft",
        "keys": [
          "⌘ + ⇧ + N"
        ]
      },
      {
        "icon": "lead",
        "label": "Create a new lead, or switch the open draft between session and lead",
        "keys": [
          "⌘ + ⇧ + ⌥ + L"
        ]
      },
      {
        "icon": "folder",
        "label": "Open draft project picker",
        "keys": [
          "⌘ + K, P"
        ]
      },
      {
        "icon": "git-branch",
        "label": "Open draft worktree picker",
        "keys": [
          "⌘ + K, G"
        ]
      },
      {
        "icon": "list-unordered",
        "label": "Open recent sessions",
        "keys": [
          "⌘ + K, L"
        ]
      },
      {
        "icon": "folder-add",
        "label": "Add Project",
        "keys": [
          "⌘ + K, O"
        ]
      },
      {
        "icon": "text",
        "label": "Focus chat input",
        "keys": [
          "⌘ + I"
        ]
      },
      {
        "icon": "list-unordered",
        "label": "Toggle prompt navigator",
        "keys": [
          "⌘ + K, N"
        ]
      },
      {
        "icon": "close-circle",
        "label": "Abort active run (double press)",
        "keys": [
          "Esc"
        ]
      },
      {
        "icon": "arrow-up-double",
        "label": "Move running work to background",
        "keys": [
          "⌘ + ⇧ + B"
        ]
      }
    ]
  },
  {
    "title": "Panels",
    "column": "right",
    "items": [
      {
        "icon": "window",
        "label": "Toggle terminal dock",
        "keys": [
          "⌘ + J"
        ]
      },
      {
        "icon": "layout-right",
        "label": "Expand or collapse panel",
        "keys": [
          "⌘ + ⇧ + F"
        ]
      },
      {
        "icon": "layout-right",
        "label": "Switch context panel surface (number key)",
        "keys": [
          "⌘ + ⌥ + 1...0"
        ]
      },
      {
        "icon": "layout-right",
        "label": "Switch session tab",
        "keys": [
          "⌘ + 1...9"
        ]
      }
    ]
  }
];

export const helpProTips: string[] = [
  "Use the command palette (⌘ + P) to quickly access all actions",
  "The 5 most recent sessions appear in the command palette",
  "Two-step shortcuts: press the first combo, then the second key — Esc cancels"
];
