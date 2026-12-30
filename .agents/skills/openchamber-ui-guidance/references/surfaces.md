# OpenChamber UI kit

Use the elevation levels in `packages/ui/src/styles/design-system.css` and shared controls in `packages/ui/src/components/ui`. Keep theme scaling, corner settings, high contrast, reduced motion and reduced transparency. The sizes below describe default desktop geometry. Preserve larger touch targets.

## Actions and feedback

Choose the primary action in context. Several independent actions in a toolbar usually need no primary. [theme system](theme-system.md) owns the Button variant table. Archive is reversible. Use a normal primary for confirmation, red text to offer deletion, solid red to confirm permanent deletion and a quiet Cancel.

Keep the action's width through loading, success and retry. In a text button, keep `ButtonFeedback` mounted around the original label and change its `state` between `null`, `pending` and `success`. In an icon button swap glyphs in the existing slot. Preserve the label, expose busy state and announce the outcome. Progress belongs on the action the user triggered. If a check must stay beside a chosen answer, reserve its space before selection. Leave useful errors visible. Test the neighbouring button's position too.

Use a compact switch before its label for immediate settings. A checkbox marks an item for selection or an option applied on confirmation. Keep the partial-selection dash. Use the label as a target where it has no independent action. Fields that need saving own their Save action; an immediately applied setting beside one should never appear to depend on it.

Look beyond React `Button`. Check native transcript rows, `chat/uiBlocks`, `chat/message/parts/htmlRender.ts`, `chat/lib/visualKit.ts`, and the extension controls in `packages/sdk/src/ui/style.ts`. Custom markup and embedded documents can carry independent styles. Preserve the author's explicit styling and sandbox boundaries.

## Surfaces

Tile classes mix the text colour into whatever is underneath. This keeps the same step visible on a page, dialog or parent tile. A fixed muted fill can be darker than the canvas in dark themes.

| Element | Treatment |
|---|---|
| Existing card, tile, group | Flat `oc-tile`, 9px corners, tone alone. A clickable tile can use `oc-tile-hover`. Work status headings brighten text and chevron only, at weight 500; expansion rotates the chevron. Align numeric summaries at the end with tabular figures. |
| Button or trigger | Default 7px corners. Use `dropdownTriggerVariants()` for a value with a soft fill and nearby muted chevron. Inline model, agent and branch triggers stay bare. |
| Field or textarea wrapper | Matte `oc-raised oc-field` with an inset hairline. Focus changes the edge to 1px neutral and shows the accent caret. `aria-invalid="true"` or `data-invalid` turns the edge red. |
| Exclusive choice | Raise the selected option on `oc-recessed` via `SettingsChipGroup` or `SortableTabsStrip variant="active-pill"` for tabs. Use `intrinsicWidth` when the group fits its labels. A 9px track holds a 7px segment with 2px inset. The indicator moves in 160ms; text stays put. |
| Workspace | 12px panel corners and 8px between separate working panels. Session tabs stay detached, 176×28px with a gently raised active tab. Preserve project icons, close slots, activity, title fade and preview styling. |
| Docked context or work status panel | `oc-panel-edge` with raised shadow, inset hairline and faint dark-theme top light. Use sidebar tone, halfway in light themes, via `usePageColors` for JS painting. A tile fill hides the tiles inside. Only floating over chat gets the dropdown edge. |
| Menu, picker popup, autocomplete, floating comment or selection menu | `oc-glass-popover oc-glass-floating` for blur and floating elevation. No extra border or wrapper shadow. |
| Tooltip | `oc-glass-tooltip`, 7px radius, 9px horizontal and 5px vertical padding, meta text and muted plain shortcut. First hover waits 400ms; movement among neighbouring controls opens immediately. |
| Toast | Shared glass, 356px desktop width, 44px for a short message. Colour the 17px status icon. Keep the close cross inside at the end and its countdown ring for timed toasts. Respect fixed undo deadlines. |
| Persistent overlays on the transcript | Opaque `oc-surface-floating oc-glass-floating` to avoid redrawing blur every streamed frame. Composer adds `oc-composer-sheen`, 14px corners and a stable edge. Match answer text size and indicate typing with the caret. |
| Modal | Opaque `DialogContent` with `oc-modal-shadow` and 14px corners. Match sticky headers to the dialog. Use a semibold title, readable explanation and emphasis on the affected object. Focus the first field or window on open so focus skips the close cross. |
| Status banner | Use `Banner` for a panel-wide notice. Subtle tint, coloured icon, neutral text, no border. Local messages need only the icon and text. Combine repeated explanations while preserving what changed, affected items and available actions. |

## Edges and overrides

- Keep lines for necessary dividers, dashed empty slots, drag targets and the full frame around large code canvases like Files or diffs. Use `border-edge-muted` for quiet dividers, `border-edge` for frames and `border-edge-strong` for firm edges. Separate layout regions with a half-pixel inset `--oc-edge-strong` shadow that takes no width. Use `--oc-elevation-ring` inset where an outer ring clips.
- Prefer `ContextMenuContent` or `DropdownMenuContent`. A custom `Popover.Popup` or `ContextMenu.Popup` using `dropdownMenuPopupClass` needs `<GlassRedrawGuard />` inside or Chromium can show the backdrop unblurred.
- A `shadow-*` utility on the same element wins over the component layer and can erase the edge of a field or button. Use `shadow-none` only for intentional removal. `oc-glass-floating` is unlayered, so a shadow on its wrapper doubles the effect.
- A raised control has a separate `dark:bg-surface-elevated` rule. Pair `bg-transparent` with `dark:bg-transparent` to clear both fills.
- Hover and focus gradients replace the sheen while active. Adding another sheen would light the control twice.
- Keep the shared neutral keyboard outline visible, including on solid controls. Avoid additional local focus shadows or accent rings.
- Space transcript content on `.chat-scroll`. Nested `.chat-message-column` elements multiply width and padding rules.
