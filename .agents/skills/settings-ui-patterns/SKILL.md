---
name: settings-ui-patterns
description: "Build or change Settings pages and configuration dialogs: controls, explanation placement, save feedback, responsive layout, navigation and search targets. For wording alone use locale-ui-patterns."
---

# Settings

A new control can look fine on its own and still make the page harder to scan. When placing a control, consider the other sections on the page. Put the control in the topic a user would look for, even when that means starting a section higher up. A select between two checkboxes usually belongs with the other fields. Use the same shape for the same choice across pages.

Build pages, rows and hints from `SettingsSection.tsx`, `SettingsPageLayout.tsx` and `SettingsInfoHint.tsx` in `packages/ui/src/components/sections/shared/`. Extend the shared primitive when a shape is missing so the next page inherits its spacing and touch behavior. Keep sections flat and group by spacing and typography. Reserve cards for browsing.

Page patterns by task:

- [Layout](references/layout.md) for sections, order, tabs, navigation, columns and responsive layout.
- [Controls](references/controls.md) for fields, choices, pickers, hints and dialog forms. `theme-system` owns shared sizes, colours and icons. `openchamber-ui-guidance` owns screen composition and stability.
- [Search](references/search.md) when adding or moving pages or controls, changing search, anchors or availability. Include stable targets in the same change.

Use `ui-api-decoupling` for runtime reads, writes, capabilities and page additions or moves. Include phone reachability in the runtime assessment. A desktop sidebar entry alone leaves the page unreachable on mobile.

## Explanations

Use `locale-ui-patterns` for strings. A self-explanatory checkbox needs just its label. Use `info` for brief background help that adds to the label. Skip action inventories. If the options already explain the choice, as with the send shortcut, even an exception can stay in the hint.

When people need to understand a condition or consequence to choose, show a title and one visible group explanation before the options. A group title alone doesn't require an explanation.

Keep security and data-loss warnings and destructive consequences visible even if the label is clear. People also need to see syntax and required placeholders while typing, and instructions during an active wizard step. Keep dynamic status, empty states and validation errors in view. If a paragraph mixes a warning with background help, move only the help to `info`.

## Save feedback

Use `SettingsPageLayout showSaveStatus` for ordinary writes. Success stays silent, slow saves show "Saving..." after about 500ms and failures show "Save failed". `updateDesktopSettings` reports automatically. Page-specific APIs call `reportSettingsSaveState` from `@/lib/persistence`. Skip local badges and success toasts.

OpenCode configuration pages omit this indicator. Follow "Autosave on the OpenCode configuration pages" in `packages/ui/src/components/sections/DOCUMENTATION.md`.
