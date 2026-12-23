# Surfaces and controls

Use the elevation levels in `packages/ui/src/styles/design-system.css`. Preserve the half-pixel hairline, lit top line, dark theme outer ring and soft shadows where the level supplies them. A 1px border looks twice as heavy and loses the top light.

Tile classes mix the text colour into whatever is underneath. This keeps the same step visible on a page, dialog or parent tile. A fixed muted fill can be darker than the canvas in dark themes.

| Element | Treatment |
|---|---|
| Card, tile, group | Flat `oc-tile`. Add `oc-tile-hover` for a clickable tile or header. Step up with `oc-tile-inset` for nested blocks, chips or keycaps. `--surface-muted` makes a dark hole. Avoid nested boxes and borders. |
| Button or trigger | Button elevation through `theme-system`. Flat ghost, chip and link actions stay flat. A styled trigger wrapped in `Button` takes `ghost` to avoid a second surface. |
| Field or textarea wrapper | `oc-raised oc-field`. Light controls use canvas fill because elevated is darker in light themes. Fields press inward in light and share the controls' light in dark. Focus brightens the edge. `aria-invalid="true"` or `data-invalid` turns it red. |
| Exclusive choice | Raise the selected option on `oc-recessed` via `SettingsChipGroup` or `SortableTabsStrip variant="active-pill"` for tabs. Independent toggles stay chips. |
| Docked context or work status panel | `oc-panel-edge` with raised shadow, inset hairline and faint dark-theme top light. Use sidebar tone, halfway in light themes, via `usePageColors` for JS painting. A tile fill hides the tiles inside. Only floating over chat gets the dropdown edge. |
| Menu, picker popup, autocomplete, floating comment or selection menu | `oc-glass-popover oc-glass-floating` for blur and floating elevation. No extra border or wrapper shadow. |
| Persistent overlays on the transcript | Opaque `oc-surface-floating oc-glass-floating` to avoid redrawing blur every streamed frame. Composer adds `oc-composer-sheen` for raised elevation. |
| Modal | `DialogContent` with `oc-modal-shadow`. Canvas `bg-background` including sticky header. The shadow includes the ring. Focus the first text field or the window on open so focus skips the close cross. |
| Status banner | Tint the fill enough to read without a border. |

## Edges and overrides

- Keep lines for necessary dividers, dashed empty slots, drag targets and the full frame around large code canvases like Files or diffs. Use `border-edge-muted` for quiet dividers, `border-edge` for frames and `border-edge-strong` for firm edges. Separate layout regions with a half-pixel inset `--oc-edge-strong` shadow that takes no width. Use `--oc-elevation-ring` inset where an outer ring clips.
- Prefer `ContextMenuContent` or `DropdownMenuContent`. A custom `Popover.Popup` or `ContextMenu.Popup` using `dropdownMenuPopupClass` needs `<GlassRedrawGuard />` inside or Chromium can show the backdrop unblurred.
- A `shadow-*` utility on the same element wins over the component layer and can erase the edge of a field or button. Use `shadow-none` only for intentional removal. `oc-glass-floating` is unlayered, so a shadow on its wrapper doubles the effect.
- A raised control has a separate `dark:bg-surface-elevated` rule. Pair `bg-transparent` with `dark:bg-transparent` to clear both fills.
- Hover and focus gradients replace the sheen while active. Adding another sheen would light the control twice.
- Focused controls use hover fill. A global rule suppresses focus rings. Omit `focus-visible:ring-*`, `focus-visible:border-ring` and field `focus-within:ring`.
- Space transcript content on `.chat-scroll`. Nested `.chat-message-column` elements multiply width and padding rules.
