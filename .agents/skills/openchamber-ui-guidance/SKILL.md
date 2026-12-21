---
name: openchamber-ui-guidance
description: "Use when designing, building or reviewing how OpenChamber UI looks or behaves on screen: composing a panel, dialog, card, list row or control; choosing surfaces, depth and borders; spacing, sizing and text density; or what moves when the user interacts."
---

# OpenChamber UI Guidance

OpenChamber's visual language and the interaction patterns the maintainer
expects without having to say them. Mechanics live elsewhere: tokens,
primitives, icons and animation styling in `theme-system`; Settings page
composition in `settings-ui-patterns`; every visible string in
`locale-ui-patterns`. This skill decides *what* a screen should look and feel
like; those decide *how* to write it.

How something looks and behaves is the maintainer's decision. Build to these
patterns, and when a change needs a pattern this skill does not cover or would
bend one, raise it as a product question before building (root `AGENTS.md`).
Tuned values (sheen, shadow, top line strength) were set by eye by the
maintainer; keep them as they are unless asked.

## Proposing a design

- **Read the code first.** Before proposing how something should look or
  behave, read the stores and components behind it: how the list is sorted,
  what counts as active, what already groups it. A proposal guessed from a
  screenshot rests on behavior the app does not have.
- **Build variants from existing precedent.** Find the app's own pattern for
  the job (the question tool's form fields, Settings chips, the Git and MCP
  banners, the dotted leaders in the Keyboard Shortcuts dialog) and vary
  that. An invented look hides the real flaws: a check inside a pill shifts
  its layout, a segmented control reads as tabs.
- **Draw variants with the real values.** Show them as an HTML page that uses
  the exact values from our CSS (tile tone, radii, paddings, table borders).
  A live screenshot works for one component that fits the viewport; crops of
  the chat tend to miss the component. Image paths in such a page are whole
  strings, never concatenated, or the images do not load.
- **One component per question.** Ask about one component per page, never a
  combined picker of several.

## Depth: controls stand up, layout lies flat

The app has one rule for depth, and every surface follows from it:

- **Every lift is one of three elevation levels.** A pressable control takes
  the button level, a surface in the layout (the composer, a panel beside the
  chat) the raised level, anything opening over the layout the floating level.
  Each level is the app's glass edge at half a pixel (a hairline ring and a
  lit top line; dark themes add a dark ring outside the light one) over soft
  shadows. The edge is the app's own look: it is lighter than a 1px border
  and stays distinct from other apps' single ring, so keep its parts when
  tuning it.
- **Controls are raised.** Anything you press or type into (buttons, dropdown
  triggers, the chosen option of a segmented choice, text fields, the
  composer) carries a hairline edge, a lit top line and a short shadow. In
  dark themes fields, buttons and pickers share one light; in light themes a
  field is pressed in, because it is a place to type, not something to press.
- **Layout is flat and set off by tone.** Cards, list tiles, groups and
  panels have no border; each is a tone step from what it sits on. A block
  inside a tile is the next step. Never box a box: a card inside a card, a
  bordered row inside a bordered list.
- **A line means something.** Draw one only where it carries meaning: a
  section divider, a dashed empty slot ("Add …"), the drop target while
  dragging, the frame of a large code canvas (Files panes, a diff) that would
  otherwise merge with the page.
- **Floating is glass plus light.** Menus, popovers, autocompletes, the
  selection and quote menus, floating comment fields: blur behind, lit top
  line, hairline, layered shadow, the same look as a dropdown. Surfaces always on screen
  over the moving transcript (the composer, status pills) are opaque with the
  same light, never blurred.
- **Status speaks through fill.** A banner or error box is a tinted fill with
  no border; the fill already says warning, error or info.
- **Focus draws no ring.** A focused control takes the hover fill; a focused
  field brightens its own edge.

Which class gives each of these, and the traps that silently undo them, is in
[references/surfaces.md](references/surfaces.md); read it before styling any surface or control.

## Quiet at rest

A screen at rest shows what the user reads and what needs them; the rest waits
for a hover, a menu or a shortcut. Every zone (sidebar header, composer
footer, a message footer, a file toolbar, the context rail) has a rest
budget: a few controls that are used all the time. Each zone gets its own
design within it; the budget only tells you when a zone has grown loud.

- **Colour carries state, and only state.** Blue (info): working. Green
  (success): finished, waiting to be read. Yellow (warning): waiting on the
  user (a question, a permission). Red: an error. Everything that is not a
  state (a pin, a picked effort, an agent's label text, a mode chip) is muted
  or plain text; an agent keeps its colour on its icon only, and the
  composer shows that icon muted at rest (`restingAgentColor`: its hue mixed
  toward the muted text), while pickers and menus listing agents keep the
  full colour. One state per
  spot: while a session waits on the user, its running mark and timer step
  aside for the yellow mark. A state's colour stays visible at rest; making
  it lighter means fewer coloured pixels (a glyph instead of a tinted pad or
  coloured text), never colour that waits for a hover.
- **Two tints are the app's voice, and stay.** The user's message bubble
  carries the theme's warm tint and a faint ring: it marks the user's own
  words, and a neutral bubble made the app read as washed out (users pushed
  back on it). Inline code in prose has its own hue, kept apart from the
  state colours (never the success green). Neither is a state, and a pass
  that removes colour "because colour is for state" leaves both alone.
- **Always-on icon rows rest a step below muted.** Plain icon buttons on the
  context rail and in the header's end cluster take `oc-quiet-icon`; the
  hovered one turns full foreground, and the zone does not light up as a
  whole. Active, badge, run and reading colours stay their own. A new icon in
  those zones takes `oc-quiet-icon`; it never fades to nothing.
- **Rarely used actions go in a menu, last in the row.** A row of icons that
  say nothing without a hover becomes the few everyday controls plus one
  "More" (`more` icon) at the end: the sidebar's pages, a file's actions
  beyond view mode, find and comment, a prompt's actions beyond revert and
  copy. A palette entry alone hides an action; the menu is the visible home.
- **Metadata at rest is what the user scans.** A message footer reads model,
  agent and duration; details that only answer a question (thinking effort,
  date) live in that fact's tooltip, and actions follow the facts on hover.
  A tooltip adds what the visible text does not say, never a copy of it.
- **Captions are bare words with room above.** A section caption (Chats,
  Pinned, In work, Projects) is a muted word at the row's size, no icon, with
  the widest gap above it, so it reads as the caption of what follows. Items
  under it carry the icons and the weight. Sections are set apart by space,
  not lines.
- **One icon size per row.** Glyphs that sit side by side share a size: 16px
  in the desktop composer footer, 17px on the context rail, 13px in message
  footers, 14px for one-line sidebar leading icons (and line 1 lead marks in
  detailed rows), and 12px for secondary sidebar row marks and line 2 metadata.
  A provider logo may take a pixel more, because logos fill less of their box.
  Solid filled marks (such as lead avatars) read heavier than hollow 2px line
  icons (`server`, `worktree`, `instance`, `edit`) at the same pixel box; keep
  row marks on one box size per line rather than drifting sizes between sibling
  row components.
- **A shortcut shows where its action lives.** An action with a keyboard
  shortcut shows it, formatted as the Keyboard Shortcuts dialog writes it
  (`formatShortcutForDisplay(getEffectiveShortcutCombo(id, overrides))`, so
  user rebindings show): muted after the label in a tooltip
  (`TooltipLabelWithShortcut`), at the end of a menu item
  (`ToolbarAction.shortcut` in toolbars).
- **A copyable value copies itself.** A file path or similar value in a
  toolbar is the copy button: it brightens on hover, a copy mark appears
  right after it, and a check answers the click.

## Stability: interaction moves only what it touches

Using a control must not shift anything the user did not touch.

- **Reveal in place.** An option that reveals more (a radio whose choice shows
  a field, a mode that adds a row) shows it where the layout already has room
  or in space the container reserves for it, so the dialog, row or page keeps
  its height. Choosing between options swaps content of the same height, or
  reserves the tallest variant; a disabled stand-in shown for the other options
  has the real control's exact shape, its reserved lines included.
- **Status lines have a reserved slot.** A control whose state can produce a
  message (loading, empty, error, done) keeps one line for it under the
  control, present even when empty, and shows the most important message
  there, truncated with the full text in a tooltip. A status that must stay
  visible stays visible in that slot; visibility is never a reason to grow the
  container.
- **Grow away from the user's focus.** A row a composer mode adds goes above
  the input, so the field the user types into stays put; a row added below
  pushes the field up while they type. This holds for every composer or input
  redesign.
- **States keep their size.** Selected, hover, active and loading states change
  colour and fill, never width, weight-driven reflow, padding or borders that
  appear from nothing. A button showing a spinner keeps its width; a skeleton
  matches what it stands in for; hover actions fade in over reserved space.
- **Collapse and expand** move only what is below them; the clicked header
  stays under the pointer.
- **A changing width eases.** A picker whose value changes width (model,
  thinking, agent, the draft's project and branch, the project name in the
  draft heading) eases into it with `useWidthMorph`; a mark that arrives after
  a choice goes after the label, so the label never shifts (the branch
  picker's uncommitted-changes mark). `theme-system` owns the motion.
- **An open popup eases into a new height.** A menu or picker list that
  narrows as the user types, an autocomplete, items that arrive late: the
  box grows or shrinks on the same spring instead of jumping, and the edge
  facing its trigger stays put. Shared menus (`DropdownMenuContent`) do it
  already; a hand-built popup calls `useHeightMorph` on its box.
- **Scrollers reserve their thumb.** Every overlay scroller keeps its 6px
  gutter whether or not it overflows, so content never shifts when a list
  crosses the threshold; a wrapper that only frames other scrollers opts out
  (`overlay-scrollbar-wrapper--no-gutter`).
- **Popups open where they fit.** Every dropdown, select, menu or picker
  opens toward the side with room for its options, never into a sliver at the
  window's edge (Mini Chat, a composer at the bottom or top). Base UI flips to
  the roomier side by default; keep that. A popup that must hold its side
  while open (a search field that stays put while results filter) turns flips
  off and takes its side from `usePopupSideOnOpen` (`components/ui/popup-side.ts`),
  with its search field on the trigger's edge. The composer's model and agent
  menus are a known exception: their search stays at the top when they open
  upward.

## Vertical space: content gets the height

Every row of chrome above the content is height the content loses. A surface
stacks as few rows as it can; the context panel refactor (#4687) is the
reference.

- **One header row per surface.** A surface's title, tabs, primary actions and
  its toggle for search share the header row it already has, rather than a
  header with a tabs row, a toolbar row and a search row under it. In the
  context panel a surface fills the panel header's toolbar slot
  (`ContextPanelHeaderToolbar`): Git puts its branch and sync controls there,
  the session context puts the session title there.
- **Name it once.** When a header or tab already names the surface or the
  session, the body shows no large title repeating it, and a generic label
  ("Context") steps aside when the surface brings its own toolbar.
- **Overflow before wrap.** A toolbar never wraps onto a second row. As width
  shrinks, the path or title truncates first, then trailing secondary actions
  move into a "More actions" menu; the primary ones stay visible (the docked
  Files toolbar).
- **Merge duplicate action rows.** Two neighbouring areas that each had a row
  of actions (the file tree and the editor) share one strip; the areas
  themselves keep their own bounds.
- **A second row carries state, never controls.** A row under the header earns
  its place only with status that belongs to the surface, such as Git's
  identity, pull request and upstream state.
- **Search where it is used.** A search that filters what the header switches
  between is a toggle in the header that opens in place (`theme-system`
  describes the toggle). A search that is the main way into a list, like the
  file tree's, stays a field at the top of that list.

## Size to content

A control is as wide as what it says, up to a cap where long values truncate:
dropdown triggers (chevron right after the value), segmented choices, chips,
buttons. Fill a column only for text fields in forms, where a full-width input
is the expected shape, and for canvases (editors, diffs, transcripts). A
segmented choice of two options stretched across a pane reads as two empty
bars.

Controls in one row share one height.

## Composition

- **Icons sit in the line they label.** A decorative or kind icon goes inline at
  the start of the title, the size of its text; secondary lines start under the
  icon, at the row's edge. A separate leading column, with the title and
  subtitle stacked beside it, leaves the icon floating in a tall empty slot and
  wastes the width under it. The one exception is an identity mark the eye scans
  down a list, such as a brand logo or an avatar, kept no taller than the text
  block beside it.
- **One row, one line where it fits.** Question every piece of metadata before
  showing it: most rows read fine with the title alone. What earns its place
  joins on one line with ` · `, never a stacked subtitle and meta line.
  Truncate a long value with the full text in a tooltip rather than wrapping a
  list row.
- **Group by space before lines.** Related things sit close, unrelated things
  apart; a divider is the last resort.

## Text and density

- **Few words.** A label names the thing; a description adds only what the
  label does not say. Explanations go behind an info hint, warnings and status
  stay visible (`settings-ui-patterns` owns the Settings policy). Wording rules
  are in `locale-ui-patterns` and `communication-style`.
- **Readable secondary text.** Secondary text is `text-muted-foreground` at
  full strength, never a fraction of it (`/50`, `/70`): every theme keeps the
  muted colour at 4.5:1, and an opacity on top drops it below. A quieter step
  between body and muted text mixes the two instead: `oc-title-rest` for a
  list title at rest, `oc-group-label` for a container's label. Only text
  nobody needs to read may fade: separators (`·`, `/`), disabled controls,
  calendar days outside the month, large empty-state illustrations. Never
  muted text on a muted fill, or a list whose every line is grey.
- **Activity rows: muted name, bright argument.** In the transcript's
  activity list every row's name is muted at regular weight, icon included
  (`--tools-description`, `--tools-icon`): tools, Thinking, groups, subagents,
  MCP tools, notices. The detail is foreground (`--tools-title`) when it is
  something the user scans for and acts on (a command, a path, a search
  query, a URL, a skill or tool argument) and muted when it is prose (a
  thinking preview, a description sentence, a summary), so a Thinking row is
  muted throughout. Durations and counts stay muted, diff counts keep their
  green and red, and a state colour (working mark, error red) still wins.
- **Dense, not cramped.** Rows are compact; tap targets meet the mobile touch
  floor; text never drops below the typography scale for density's sake.

## States

- Text-like buttons and list rows show hover by colour (text at 80% turning
  full); sidebar session rows are the exception and keep their faint fill.
- Tooltips on dense rows open above their element so they never cover the
  neighbouring actions.

## The phone

The same control stays under the same spot of the thumb from screen to screen.
Differences of a few pixels between screens read as drift, so reuse these
instead of restating them.

- **Top bar.** Every screen and drawer takes `MOBILE_HEADER_CLASS`,
  `MOBILE_HEADER_BUTTON_CLASS` and `MOBILE_HEADER_TITLE_CLASS` from
  `components/ui/mobileHeader.ts`: 56px tall, 40px round buttons centred 28px
  from the edge, the title starting at 60px. Back is `arrow-left`, close is
  `close`, in that bar, never drawn ad hoc.
- **Touch sizes.** List rows are 44px (`min-h-11`), other touch controls at
  least 36px. The in-app browser runs with a mouse and hides these: measure with
  touch emulation (`scripts/perf/cdp.mjs`), and leave keyboard, camera and
  native gestures to a real device.
- **What opens.** Picking a value or searching opens a sheet
  (`MobileOverlayPanel`, `MobileSheetList`): flat rows, a fill and a check on the
  selected one, uppercase captions, flat search. A short list of 2 to 5 actions
  stays a dropdown. Every dialog on a phone is a bottom sheet. The menu icon is
  the horizontal `more`.
- **Words over icons.** A phone has no tooltips. An icon stands alone only when
  it reads by itself; otherwise the control says what it does in words. When
  three worded actions do not fit one row, the most familiar icon gives up its
  word.
- **Hidden gestures.** A long press only repeats an action or guards a dangerous
  one. Anything important also has a visible way in, through `···`.
- **Less than the desktop.** Fine control stays off the phone when it costs
  height: the editor's find is one row with no replace or options, the diff has
  no whitespace toggle. Clear what a wider layout set, so a hidden option cannot
  keep changing the result.
- **Long names.** Lead with the file name, whole; the folder goes on a muted
  line below and truncates first.
- **Numbers.** Only what the client really knows. A long session holds just its
  tail, so never sum over loaded messages and call it the session's total, and
  label a figure with what it covers. Tokens read compact (`13.7M`).
- **Colour marks state.** A control at rest is muted; colour means something
  happened.

## Review before finishing

A UI change is done when each holds on the changed screens:

- every surface follows the depth rule, with no box inside a box and no line
  without a meaning;
- interacting with each control moves nothing it did not touch, and each
  popup opens toward the room in the smallest window that shows it;
- no surface stacks a header, tabs, toolbar and search as separate rows, and
  no toolbar wraps;
- controls hug their content; only form fields and canvases fill;
- icons sit inline, rows read in one line where they fit;
- the zone stays within its rest budget, and colour marks only state;
- the screen was checked in both light and dark themes.
