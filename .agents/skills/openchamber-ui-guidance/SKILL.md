---
name: openchamber-ui-guidance
description: "Design, build or review screen layout and interaction: panels, dialogs, rows, controls, visual hierarchy, density, state colours, popups, layout shifts and phone UI."
---

# Screen design

For new patterns or departures, follow the product decision rules in root `AGENTS.md`. Preserve the hand-tuned sheen, shadows and top lines when changing layout. A global adjustment changes unrelated screens.

For proposals showing grouping, order or active state, use the actual store and component rules. A screenshot alone can suggest a grouping the app doesn't have. Vary the app's closest precedent using real CSS values so issues like a checkmark shifting the label show up in the proposal.

When presenting component choices to the maintainer, keep each question and each HTML page to one component so the answer identifies the choice. Use complete image paths as single strings because concatenated paths can fail to load. A live screenshot works if the whole component fits.

See [surfaces](references/surfaces.md) for control styling and [phone UI](references/phone.md) for phone screens and drawers. Use `theme-system` for primitives, tokens, icons and animation, `rtl-layout` for direction, `settings-ui-patterns` for Settings and `locale-ui-patterns` for strings.

## Depth

- **Controls stand up.** A lit top edge, a hairline and a short shadow tell you where to press or type. In dark themes buttons, pickers and fields share the same light. In light themes a field sits slightly inward to suggest a place to type. Focus brightens its edge. Other controls use the hover fill for focus.
- **Layout lies flat.** Separate cards, list tiles and groups from the page by a change in tone. A border around every row gives the layout the same emphasis as its controls.
- **Separate nested content by tone.** If a tile needs an inset block, take the next tone step. Keep a panel on its own page colour so the tiles inside still stand out.
- **A line means something.** Start with space between sections. A line can mark a necessary division, a dashed empty slot or a drop target. Frame a large code canvas when it would otherwise merge with the page.
- **Use the lift that matches the element.** A button has the shortest shadow. The composer and panels beside chat sit at the raised level. A menu opening over them takes the floating level. The fine edge and top light stay distinct at all three levels.
- **Floating is glass.** Temporary menus, popovers and comment fields blur the page behind them. Keep the same light on the composer and status pills over a moving transcript, but make them opaque. A blur there would redraw on every streamed frame.
- **Status speaks through fill.** A tinted banner already marks a warning or an error. If it's hard to see, strengthen the tint and leave the border off.

## Quiet at rest

- **Each zone has a budget.** Look at a toolbar or footer before hovering. Leave the few controls people use all the time, and enough room to read what they act on. A file needs view mode, find and comment. A prompt needs revert and copy.
- **Rare actions stay discoverable.** Put them in a final More menu with the `more` icon. A command palette entry alone requires people to know what to search for.
- **Colour carries state.** Blue means working, green finished and unread, yellow waiting for input, red an error. Keep the signal visible at rest so people can scan for what needs them. To quiet it, reduce the coloured area to a glyph.
- **One spot shows one state.** A question or permission replaces the running mark and timer because the next move belongs to the user.
- **Keep identity distinct from status.** Pins, effort, mode chips and agent names stay neutral. Agent icons keep their identity colour in pickers and menus where people choose between them. Mute the composer icon at rest with `restingAgentColor`.
- **Keep the two deliberate tints.** The warm bubble and faint ring mark the user's own words. A neutral bubble makes the conversation look washed out and the turns harder to tell apart. Inline code needs its own hue so it stands out in prose without looking like success or another state.
- **Brighten only the hovered icon.** Plain end icons in the header and icons on the context rail use `oc-quiet-icon`. They stay visible a step below muted and turn foreground individually. Active, badge, run and reading colours keep their meaning.
- **Show what people scan.** A message footer gives model, agent and duration. Put effort and date in the relevant tooltips. Reveal actions after the facts on hover. A tooltip adds what the visible text does not say or reveals truncated text. Skip one that would repeat the label. Open dense-row tooltips above the row so they leave neighbouring actions clear.
- **Show the effective shortcut.** Include rebindings with `formatShortcutForDisplay(getEffectiveShortcutCombo(id, overrides))`. Put the shortcut muted after the tooltip label via `TooltipLabelWithShortcut` and at the menu item's end via `ToolbarAction.shortcut`.
- **Let a value copy itself.** A toolbar path doubles as its copy button. Brighten it and reveal a copy mark immediately after it on hover. Confirm the click with a check.

## Content gets the height

- **Share one header row.** Every additional strip costs a line of content. Fit the title, tabs, primary actions and search toggle into the existing header. Use `ContextPanelHeaderToolbar` in context panels. Settings has its own tab layout.
- **Name the view once.** A tab or header that names the session makes another title in the body redundant. Drop a generic heading when the toolbar identifies the view.
- **Share neighbouring actions.** The file tree and editor can share one strip while each pane keeps its own bounds. Reserve a second row for status such as Git upstream details.
- **Move overflow into More.** Truncate the title or path first, then move trailing secondary actions into the menu. Keep primary actions visible and the toolbar on one line as the pane narrows.
- **Put search where it's used.** A filter for the current view opens in place from a header toggle. When search is the main way into a list, keep the field visible above that list.

## Size to content

- **Fit the label.** Buttons, segmented choices, chips and triggers hug their contents up to a truncation cap. Keep the chevron beside the value. Two short choices stretched across a pane look like empty bars.
- **Give working space to content.** Form text fields can fill their allotted column. Editors, diffs and transcripts use the available canvas. Match control heights within a row using the variants and form exceptions in `theme-system`.

## Rows and text

- **Group by space.** Give the largest gap to the space above a muted, row-sized caption. That makes it read with the items that follow. Put weight and icons on those items.
- **Keep icons inline.** A decorative icon starts the title at text size. Secondary lines start at the row edge to reclaim the width under it. Reserve a column for an identity mark people scan down the list, like an avatar. Keep it within the height of the text block.
- **Match adjacent glyphs.** Use 16px in desktop composer footers, 17px on the context rail, 13px in message footers and 12px for sidebar marks. Provider logos may need 1px extra because they fill less of their box.
- **Prefer one line.** Start with the title alone. Join necessary metadata with ` · ` where it fits. Truncate with full text in a tooltip on desktop. Keep explanations behind info hints, warnings and status visible. Keep rows compact within the typography scale.
- **Keep secondary text readable.** Use full `text-muted-foreground`. Extra opacity can break 4.5:1 contrast. Avoid muted on muted and all-grey lists. Between body and muted use `oc-title-rest` for titles and `oc-group-label` for group labels. Only incidental separators, disabled controls, out-of-month days and large empty illustrations may fade.
- **Use colour for hover.** Text-like actions and list rows brighten from 80% foreground on hover. Sidebar sessions keep a faint hover fill.
- **Emphasize actionable arguments.** In transcript activity people scan for the path, command or query. Give it foreground `--tools-title`. Keep names and icons regular and muted across tools, Thinking, groups, notices and subagents with `--tools-description` and `--tools-icon`. Mute prose, Thinking previews, counts and durations. Keep diff counts green/red and let status colours win.

## Interaction moves only what it touches

Keep unrelated content still. Check the text itself during transitions. A stationary container can hide a bounce inside.

- **Reveal in place.** When a choice reveals a field, reserve the tallest option including its status lines so the dialog keeps its height. A disabled stand-in needs the real field's exact shape.
- **Reserve a status line.** Where feedback would shift nearby controls, reserve one line under the control even while empty. Show the highest-priority message there. Keep persistent status visible and provide the full text in a tooltip on truncation.
- **Grow away from focus.** Add composer rows above the input so it stays put while someone types. A disclosure moves content below the clicked header, keeping the header under the pointer.
- **Keep states the same size.** Preserve padding, border footprint and text metrics through selection, hover and loading. A spinner keeps the button's width. Match skeletons to content and fade actions over reserved space.
- **Ease changes to content size.** Follow `theme-system` for value-driven picker widths and open popup height changes. Keep the edge facing the trigger fixed. Append late marks after the label so they don't shift it.
- **Reserve the scrollbar gutter.** Keep 6px even without overflow so the first extra row doesn't shift the entire list. Only wrappers framing other scrollers use `overlay-scrollbar-wrapper--no-gutter`.
- **Open toward space.** Check popups in the smallest supported window. Let Base UI flip toward the roomier side. If filtering would move the search field, choose the side once with `usePopupSideOnOpen` in `components/ui/popup-side.ts` and disable further flips. Anchor search on the trigger edge. Composer model and agent search stays at the top even when opening upward.

Compare affected styling in light and dark themes. Contrast or elevation can fail in just one.
