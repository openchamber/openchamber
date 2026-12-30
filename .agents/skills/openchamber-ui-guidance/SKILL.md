---
name: openchamber-ui-guidance
description: "Design, build, debug or review OpenChamber UI: layout, RTL, interactions, feedback, themes, icons, animation, keyboard navigation, drag reordering, Settings, chat cards, extension controls and phone UI. Also for UI copy, accessible labels, native menus, translations and supported languages."
---

# OpenChamber UI

For UI strings, tooltips, placeholders, errors, toasts, accessible labels, native menus, tray text, translations or language support, read [UI language](references/localization.md). For wording alone, skip the visual checks below.

Start with the task someone is doing. In a busy chat they should be able to read the answer, spot a session waiting for them and get back to typing without searching for the cursor. Keep the warm tones and density. Spend contrast on the thing they need next.

## How to work

1. Look at the surrounding screen at its usual size. Where does the eye go first? Which value identifies the object? What will someone click next? Check the same action elsewhere in the app before designing a variation. Follow root `AGENTS.md` for changes to grouping, defaults and behavior.
2. Read the [UI kit](references/surfaces.md) for controls, feedback and surfaces. Trace the rendered element through its caller, shared component and final styles. Check the actual winning rule in the browser when local overrides disagree. A fix to `Button` can miss a native chat row or an embedded page.
3. Exercise the interaction at normal speed. Leave the pointer where you clicked. Watch the label, its neighbours, the caret and the row beneath. Repeat with the keyboard. If the result arrives too fast to inspect, hold the operation pending in a local fixture.
4. Inspect the whole screen again with real component sizes and representative content. Fix visible defects in scope and replay the interaction that exposed them. For a visual review, report the exact state and what the user sees. Use [the detail review](references/detail-review.md) for transitions, shared components, cross-screen changes and final visual review.

Read the matching references:

- [Theme system](references/theme-system.md): styling, tokens, icons, buttons, pickers, menu navigation, animation and waiting indicators.
- [RTL layout](references/rtl-layout.md): layout changes, mixed text, horizontal scrolling, resize handles, arrows, icons and slides.
- [Drag reordering](references/drag-to-reorder.md): sortable lists, tabs, wrapping chips, touch gestures and `@dnd-kit` drops.
- [Settings](references/settings-ui-patterns.md): pages, configuration dialogs, controls, explanations, save feedback, responsive layout, navigation and search targets.
- [Phone UI](references/phone.md): touch screens and drawers.

## Design proposals

For proposals showing grouping, order or active state, use the actual store and component rules. A screenshot alone can suggest a grouping the app doesn't have. Vary the app's closest precedent using real CSS values so issues like a checkmark shifting the label show up in the proposal.

When presenting component choices to the maintainer, keep each question and each HTML page to one component so the answer identifies the choice. Use complete image paths as single strings because concatenated paths can fail to load. A live screenshot works if the whole component fits.

## Depth

- **Emphasize the next action.** A solid button like Send marks the local primary action. Use soft tones for secondary buttons and pickers. Fields sit slightly inward. Keyboard focus uses a neutral outline. The composer keeps its edge still while typing.
- **Layout lies flat.** Separate cards, list tiles and groups from the page by a change in tone. A border around every row gives the layout the same emphasis as its controls.
- **Separate nested content by tone.** If a tile needs an inset block, take the next tone step. Keep a panel on its own page colour so the tiles inside still stand out.
- **A line means something.** Start with space between sections. A line can mark a necessary division, a dashed empty slot or a drop target. Frame a large code canvas when it would otherwise merge with the page.
- **Use the lift that matches the element.** The composer and panels beside chat sit at the raised level. A menu opening over them takes the floating level. Keep workspace panels separate. Apply tile styling only to existing groups; adding cards is a grouping decision.
- **Floating is glass.** Temporary menus, popovers and comment fields blur the page behind them. Keep the same light on the composer and status pills over a moving transcript, but make them opaque. A blur there would redraw on every streamed frame.
- **Keep the message readable.** Use a coloured status icon and neutral text. A panel-wide warning can carry a faint tint. Put a local error beside the field or action that can resolve it.

## Quiet at rest

- **Each zone has a budget.** Look at a toolbar or footer before hovering. Leave the few controls people use all the time, and enough room to read what they act on. A file needs view mode, find and comment. A prompt needs revert and copy.
- **Rare actions stay discoverable.** Put them in a final More menu with the `more` icon. A command palette entry alone requires people to know what to search for.
- **Colour carries state.** Blue means working, green finished and unread, yellow waiting for input, red an error. Keep the signal visible at rest so people can scan for what needs them. To quiet it, reduce the coloured area to a glyph.
- **One spot shows one state.** A question or permission replaces the running mark and timer because the next move belongs to the user.
- **Keep identity distinct from status.** Pins, mode chips and agent names stay neutral. Keep the composer's effort hue readable at reduced saturation: people use it to spot the current level. Agent icons keep their identity colour in pickers and menus where people choose between them. Mute the composer icon at rest with `restingAgentColor`.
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
- **Give working space to content.** Form text fields can fill their allotted column. Editors, diffs and transcripts use the available canvas. Match control heights within a row using the variants and form exceptions in [theme system](references/theme-system.md).

## Rows and text

- **Group by space.** Give the largest gap to the space above a muted, row-sized caption. That makes it read with the items that follow. Put weight and icons on those items.
- **Keep icons inline.** A decorative icon starts the title at text size. Secondary lines start at the row edge to reclaim the width under it. Reserve a column for an identity mark people scan down the list, like an avatar. Keep it within the height of the text block.
- **Match adjacent glyphs.** Use 16px in desktop composer footers, 17px on the context rail, 13px in message footers and 12px for sidebar marks. Provider logos may need 1px extra because they fill less of their box.
- **Prefer one line.** Start with the title alone. Join necessary metadata with ` · ` where it fits. Truncate with full text in a tooltip on desktop. Keep explanations behind info hints, warnings and status visible. Keep rows compact within the typography scale.
- **Keep secondary text readable.** Use full `text-muted-foreground`. Extra opacity can break 4.5:1 contrast. Avoid muted on muted and all-grey lists. Between body and muted use `oc-title-rest` for titles and `oc-group-label` for group labels. Only incidental separators, disabled controls, out-of-month days and large empty illustrations may fade.
- **Use colour for hover.** Text actions, standalone icons and section headings brighten without a fill. Use an intermediate text tone for a heading at rest and brighten its chevron with it. Menu items and session rows keep a faint hover fill.
- **Keep answers prominent.** Give chat prose full contrast. Tool group headings use medium weight and an intermediate tone. In expanded activity, emphasize the path, command or query via `--tools-title`. Use smaller monospace for shell commands, quieter `--tools-description` and `--tools-icon` for the action, and readable muted counts and durations. Preserve diff and status colours.

## Interaction moves only what it touches

Keep unrelated content still. Check the text itself during transitions. A stationary container can hide a bounce inside.

- **Reveal in place.** When a choice reveals a field, reserve the tallest option including its status lines so the dialog keeps its height. A disabled stand-in needs the real field's exact shape.
- **Reserve a status line.** Where feedback would shift nearby controls, reserve one line under the control even while empty. Show the highest-priority message there. Keep persistent status visible and provide the full text in a tooltip on truncation.
- **Grow away from focus.** Add composer rows above the input so it stays put while someone types. A disclosure moves content below the clicked header, keeping the header under the pointer.
- **Keep states the same size.** Preserve padding, border footprint and text metrics through selection, hover and loading. A spinner keeps the button's width. Match skeletons to content and fade actions over reserved space.
- **Ease changes to content size.** Follow [theme system](references/theme-system.md) for value-driven picker widths and open popup height changes. Keep the edge facing the trigger fixed. Reserve space for late marks. A completion check changes feedback only, so it should never resize the control.
- **Reserve the scrollbar gutter.** Keep 6px even without overflow so the first extra row doesn't shift the entire list. Only wrappers framing other scrollers use `overlay-scrollbar-wrapper--no-gutter`.
- **Open toward space.** Check popups in the smallest supported window. Let Base UI flip toward the roomier side. If filtering would move the search field, choose the side once with `usePopupSideOnOpen` in `components/ui/popup-side.ts` and disable further flips. Anchor search on the trigger edge. Composer model and agent search stays at the top even when opening upward.

Check the changed UI in light and dark themes. For handoff, say which interaction you tried and where. Distinguish an isolated control check from the complete flow in the app. Name any affected runtime or state you could not verify and why.
