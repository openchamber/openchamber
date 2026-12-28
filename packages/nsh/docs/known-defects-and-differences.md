# Known defects and differences of the NSH port

Taken on 28 December 2026 from the notes of the port and matched with the titles of what landed until `63a6c260d0`. **Nothing here was replayed for this list.** An entry can be repaired already, so the first step is always to see it on today's branch:

- looks: `loop compare UNIT`, or a scenario for a border, an icon or what stands inside an editor
- behavior: `loop probe start`, then the steps in the entry
- a desktop entry: on a package, through the owner of that machine

Remove an entry in the landing that repairs it. Add one when you find a defect that you don't fix: what a person sees, where, how to see it, whether it was played or only read in the code. "Read" below means nobody saw it.

Security leads are not listed here, because this repository is public. The lead has them in `~/.openchamber-nsh/handover/security-open.md`.

## Kept on purpose

Do not repair these. The lead or the maintainer decided them.

| Difference from React | How to see it |
|---|---|
| With one menu open, a press on another menu's button opens that one at once. React needs a second press, a defect of its own | Open a menu in the header, press its neighbour |
| File trees answer arrows, Home, End and typed letters. React's do not | Focus a file in Files, press Down |
| No orange focus ring on header buttons and the "Projects section" handle. React's ring is a CSS mistake there: its design says the fill alone shows keyboard focus | Tab through the header |
| After Escape, the Add trigger inside Customize sections gets the focus back, and it keeps its hover look while its menu is open | Customize sections > New section > Waiting on me, open Add, press Down, then Escape |
| A menu row under the mouse can be highlighted more weakly than in React after a key was pressed before | Press Escape, open a dropdown, point at a row |
| "Open context panel" takes presses 7 px lower at 120% interface size on a touch screen | Touch, 1024 px wide, press the top right of the Work status row |
| Labels of 12 px on a 12 px line stand half a pixel low | Walkthrough: "Key change", "Cost", "Context" |
| A truncated title on Windows loses the bottom of its g, as in Electron | Windows, a long chat title with a g |
| When typing starts at once after a press on a file link, all letters stay in the message. React splits them between the message and the file | Press a file link, type within 80 ms |
| macOS: a click on an empty part of a diff or Markdown preview in the first seconds after start leaves the keyboard in the message field | Start, open a diff, click its empty part, type |
| macOS: New session pressed while early letters arrive leaves the first ones in the old chat | Type during the start, press New session at about 1 s |

## Desktop

| Name | What a person sees | How to see it | State |
|---|---|---|---|
| `early-drag-letter` | macOS: a letter typed just after dragging a panel edge during the start can be lost | Type "ab" at the start, press a panel edge at 0.8 to 0.9 s, drag, let go, type "c". 2 to 5 of 30 starts | Seen. Best guess: the moment the keyboard moves from the early field to the message field |
| `chat-row-moves-at-start` | A chat row in the sidebar moves 44 pt about 0.1 s after it appears, so a click can hit its neighbour | Start, watch the row, click at about 1.26 s | Seen, 1 to 4 of 4 starts |
| `html-preview-loads-three-times` | Windows: an open HTML preview loads three times during a start | Leave an HTML preview open, restart | Seen. Electron not compared |
| `csv-row-budget` | A CSV with 96 MB of text shows 43,602 of its 100,000 rows. Electron shows all | Open such a file | Seen. The reader has a budget of about 128 MB |
| `windows-spelling-language` | Windows: with a Ukrainian keyboard every English word is marked as wrong | Set that keyboard, type an English word | Seen. Electron not compared |
| `terminal-text-one-point-low` | Terminal text stands 1 to 2 px lower than in Electron, emoji are a little larger and Japanese signs are spaced wider | The terminal beside Electron, one of each on a line | Seen on a Mac |
| `terminal-proportional-font-drift` | With a code font that is not monospace, terminal letters leave their columns | Set such a font, open the terminal | Read |
| `caret-empty-line-under-rtl` | macOS: the caret on an empty line under an Arabic one stands about 4 pt high | Type an Arabic line, Enter, click the first line, then the empty one | Seen before the later caret repairs. Look again first |
| `native-wheel-popup-lists` | A new scroll over a `/`, `@` or `#` list at its end moves the form behind it | Scheduled task > Prompt, type `/`, scroll the list to its end, scroll again | Read |
| `session-switcher-no-flip` | With no room beside its trigger the session switcher slides off it. React flips it | Narrow window, open the switcher | Read |
| `file-links-late` | On a start, file names in a reply first draw plain and become links 10 ms later, moving a word | Restart on a chat with file names | Seen, 2 of 6 starts |
| `app-focus-clears-selection` | macOS: the app moving the focus during a press clears the text selection | No known steps | Read |
| `imported-theme-rows` | An imported theme's `selectedEdge` and its busy, waiting and failed row colors may be ignored | Import a theme with `parts.sessionRow` | Unclear: chat rows were repaired later |
| `keyboard-menu-place` | A context menu opened from the keyboard is placed by the row, not by its button | Focus a sidebar row, press the menu key | Read |
| `ghostty-dir-relative` | Packaging: a relative `OPENCHAMBER_GHOSTTY_DIR` means one folder to the early check and another to Cargo | Give it a relative path. No wrong package can come of it | Read |
| `package-dead-add-project` | Only in package `8f3663929e`, repaired on the branch after it: "Add project" in the project picker beside the message field closes the picker and opens nothing. Use Cmd+K then O, or File > Add Workspace | New chat, Choose project, "Add project" in that package. Remove this row when a newer package replaces it | Seen by the maintainer on a Mac |
| `ghostty-windows-source-paths` | The Windows terminal library holds paths of the machine that built it | `strings` on the library. `Build.ps1` leaves out `.strip = true` | Seen in the library, not checked in the app |
| `start-strip-dead` | macOS: on the screens "Starting the local OpenChamber server…" and "Could not start or connect…" a double click on the top strip of the window does nothing. It should zoom the window, as it does once the app is open | Start, double-click 8 pt below the top edge | Seen on package `8f3663929e` |
| `browser-tab-icons` | Browser panel tabs show a globe, never the site's icon | Open a page in the browser panel | Seen. Switched off until the security review of `editor-ssh-tabs`, see [parked work](parked-work.md#waits-for-a-decision-or-a-review) |
| `windows-first-start-loses-letters` | Windows: letters typed right after the window appears can all be lost | Type at once on the first start of a new package. 1 of 36 starts, the one whose message field came 11.8 s after the window. Three more first starts lost nothing | Seen on package `8f3663929e`, cause not searched |
| `windows-letter-at-press-lost` | Windows: during a start, one letter typed right after the mouse goes down on empty space is lost | Press and type almost at once. 20 of 40 forced plays | Seen on package `8f3663929e`, cause not searched |
| `windows-field-selection-pale` | Windows: selected text in Settings search and in the file comment field has the system's pale blue behind it in place of grey. White letters on it are hard to read in a dark theme | Dark theme, type in Settings search, Ctrl+A | Seen on package `8f3663929e`. The message field was repaired in `8bf35b4fd3` |
| `windows-reply-selection-invisible` | Windows: a selected chat reply shows its toolbar but no highlight | Select words of a reply with the mouse | Seen on package `8f3663929e` |
| `windows-space-localhost` | Windows: a localhost link or project action of an isolated space opens this computer's localhost in the user's browser | Press such a link in a space's chat | The fix is in the [parked browser panel](parked-work.md#windows-browser-panel) and does not need the panel |

Not a defect but slow: the first start of a new Windows package, because Defender reads every file.

## Web and shared

| Name | What a person sees | How to see it | State |
|---|---|---|---|
| `usage-section-redraw` | Nothing, it costs time: Work status draws Usage again when a refresh brings the same values | `loop pair tools/nsh-lab/loop/scenarios/usage-quiet.mjs` | Seen |
| `button-click-focus` | A mouse click on a shared `Button` does not take the focus, so Tab goes on from the element before | Click a Settings filter chip, press Tab | Seen. A repair in `ui/button.tsx` touches every button |
| `machine-tool-view` | An agent on another machine is told that a file, page or browser opened, and nothing opens | Ask an agent of a machine session to open a file | Read |
| `display-menu-end` | End in the Display mode menu stops at "Expand all" instead of "Mark all as read" | `loop pair tools/nsh-lab/loop/scenarios/page-app-menus.mjs` | Seen. Needs an engine prop that a menu opts into |
| `chat-download-link-web` | A download link to a file in a reply does nothing in the web app | Ask for a link with `download` to a project file, press it | Seen. Works in the desktop app |
| `tel-links` | `tel:` and `sms:` links in a reply do nothing. React in a browser opens them | A reply with `[call](tel:123)`, press it | Seen. Needs a security look |
| `opener-focus-after-escape` | After Escape the "Add project" button has a fill but no ring, "Customize sections" a ring but no fill. React shows both | Open each, press Escape | Seen |
| `focus-after-add-project` | After a project is added the focus goes to the message field, in React to an unnamed element | Add a project | Seen. Find that element first |
| `shell-duration-after-stop` | Right after Stop React shows a duration beside "Shell", NSH none | Stop a running command | Seen |
| `quote-mark-sideways-scroll` | A quote comment on a word in a wide table stays at the word's old place after a sideways scroll | Comment on a word, scroll its table sideways | Read. Needs an engine change |
| `quote-anchor-code-label` | A quote across a code block with a language label is not marked in the other app | Quote from text into such a block, open the chat in React | Read |
| `quote-reveal-scroll-short-chat` | Opening a sent quote in a short chat leaves the chat at its top; React scrolls 127 px down | Quote the first answer, send, press the quote | Seen |
| `queued-prompt-hides-open-question` | A page that still waits for an answer can say "Not answered" once a prompt is queued | Queue a prompt while a page waits | Read |
| `side-return-older-text` | One chat shown in two places can keep older text after one of them closes, until the next read | No known steps | Read |
| `side-row-own-signals` | A side panel row can stop updating after the main chat leaves the same session | No way found to reach it | Read |
| `plan-source-comment-looks` | The comment field in a plan's source has the code font, rows of 24 px instead of 20 and an empty strip below | Project knowledge > Plans > a plan > eye off, comment on a line | Seen |
| `editor-line-fill-6px` | A highlighted line in Files starts at the text, in React 6 px before it | Open a file, comment on a line | Seen. Repaired in the parked [`doc-trial-look`](parked-work.md#doc-trial-look) except for the strip behind an open comment card |
| `hunk-pill-cut-one-line` | The Stage and Revert pill of a one-line diff is cut at its lower edge | Git, a file with one changed line | Read |
| `hunk-pill-blocks-clicks` | An invisible box around that pill takes clicks on the code below | The same, with comments on | Read |
| `menu-size-one-pixel` | Some menus and one Settings button are 1 to 2 px off React | `loop pair` of the display menu at 1454 px | Seen |
| `walk-header-details` | Some Walkthrough header buttons stand 1 px left, long step names wrap instead of being cut | Open a Walkthrough with long names | Seen |
| `take-over-french-label` | "Take over" in French takes two lines, in React one | French interface, the worktree menu | Seen |
| `vim-undo-joins-outside-changes` | In Vim mode two outside changes of a file are one undo step | Let an agent edit an open file twice, press `u` | Read for React |
| `vim-error-wraps` | A long Vim error wraps; React cuts it | Vim mode, `:sort /(/` | Seen |
| `preview-sup-sub-size` | Superscripts in a file preview may keep React's old fixed size | Preview with `<sup>`, editor font 12, interface 150% | React's change was not in the port's `packages/ui`. Look again after the main merge |
| `disclosure-spacing` | The chevron beside a heading in a summary is about 2 px low; summary headings from raw HTML have no size | A reply with `<details><summary><h3>` | Partly repaired. Look again |
| `footnote-returns` | Footnotes have no return arrow | A reply with `[^1]` | Seen |
| `cell-disclosure-content` | Alerts and several pictures inside a disclosure in a table cell stay as written | Such a table in a reply | Read |
| `code-block-height` | Code blocks in replies stand about 6 px lower than React's; two tab tooltips can show at once | `loop pair` of a reply with code | Seen, 27 December |
| `copy-list-item-number` | Copying one item of a long list copies its number too | Copy one item of a numbered list | Seen. HTML copying changed since |
| `notes-key-and-rail-menus` | Notes on Ctrl+Shift+Y does not open from the message field; rail menus for the menu key are 19 to 25 px off | Focus the message field, press the key | Seen. Look again |
| `uncovered-dialog-focus` | A dialog uncovered by a closing one focuses Close instead of its first control | Open a dialog from a dialog, close the upper one | Seen. Partly on purpose since `2ebe04d610` |
| `timeline-key-in-browser` | Ctrl+Shift+L opens the Diagnostic timeline in a browser. In React it does nothing there | Press it in the web app | Seen |
| `drop-leave-before-drop` | Dropping a file calls the leave handler before the drop handler | `loop pair tools/nsh-lab/loop/scenarios/page-events.mjs` | Seen, 2 of 2 |
| `rtl-table-one-pixel` | A right-to-left table can rest 1 px short of its edge after dragging the right panel | Arabic table, wrap off, drag the panel | Seen, not each time |
| `missing-file-word-shift` | Words after the name of a file that does not exist move 11 px once | A reply that names such a file | Seen. Repaired in part by `50c81231d5` |
| `find-in-files-focus`, `browser-auth-focus` | The focus may stay in the message field when a match opens as a preview, or leave the browser's sign-in prompt | Find in files, open a Markdown match | Read |
| `picker-jumps-in-narrow-column` | The model picker near the left edge of a narrow chat can jump to the other side of its trigger | A narrow chat column, open the picker | Read |
| `sidebar-rows-jump-at-start` | After a reload the sidebar rows move down 172 px once | `loop pair tools/nsh-lab/loop/scenarios/start.mjs` | Seen, comes and goes |
| `settings-tablet-length` | General in Settings is about 250 px shorter than React's on a touch tablet | `loop pair tools/nsh-lab/loop/scenarios/later-sections.mjs --only "sections arrive on a tablet"` | Seen before later size repairs |
| `keyed-source-limit` | Nothing yet: a very large keyed list is compared row by row on the web | No known steps | Read |
| `export-cell-disclosure` | Nothing yet: Markdown export keeps pictures inside a disclosure in a table cell | Nobody calls that export. Repair it before it is connected | Read |

## Speed

- **The start is behind React.** With the page layer off, the first session row came about 0.6 s later and the main thread worked about 0.5 s more, half of it before the screen and half after (26 and 27 December). The causes are script, compiling and many small tasks. Style and layout cost less than in React.
- **The first opening of a chat** in the web app had a longer worst frame than React's on 25 December, although the whole chat was there sooner. Not timed again for this list.

See it with `loop pair tools/nsh-lab/loop/scenarios/start.mjs --profile` and `switch.mjs --profile`. The lab no longer has a timing command.

## Tests

- Tests that come and go are in `tools/nsh-lab/loop/tests/quarantine.json`, each with an owner.
- The browser tests of the engine (`node --test nsh.test.mjs` in `crates/nsh-platform-web/web`) had five known failures on 26 December.
- `bidi::pure_ltr_layout_is_unchanged` and its right-to-left twin in `nsh-platform-web` fail since the font stub's text grew longer. Only the tests are wrong.
- `stale-highlighter-gate`: no check notices when the embedded highlighter is out of date (`tools/highlight/assets.ts --check` is never called).

## Leads from old copies, not checked

These come from a sweep of old tasks on 27 December. Their copies are gone or never landed, and later work repaired some. Compare the unit before you do anything else.

| Lead | Look at |
|---|---|
| The expanded Changes panel is a flat list instead of React's file tree | `changes-panel-rows.mjs` |
| The active session tab has another ellipsis, folder icon and shade | `panel-tabs.mjs` |
| Session group rows sit 8 px low, loading sessions show under empty projects | the sidebar of an empty project |
| Unnamed Tab stops before the Context, Git, Files, Terminal and Browser buttons | Tab through the right rail |
| Work status column: an extra Tab stop | `work-status-place.mjs` |
| Skill fields: a check on MCP skills, instruction colors, a clipped "Agents use it" | Settings > Skills |
| Settings > Sessions cuts the bottom of letters such as g | Settings > Sessions |
| Page blocks sit 4 to 5 px low | a chat with a shown page |
| Web search cards: two heights | `loop compare` of the card's unit |
| Workflow forms: font of rows and long paths | the New workflow form |
| The same chat open in both columns with different typed text: a send that fails in one field can erase the text of the other. Read, no test | a side chat of the open chat, the server stopped |
| After a fast scroll during a reply the chat stops following it, in about a quarter of the runs on a Mac in December. `follow-end.ts` | scroll up and back down during a long reply |
| The message field does not get the focus back when the person returns from another app. Seen in four starts driven by a script, never by hand | switch to another app and back, type |
| Quitting during an install on an SSH machine and connecting again within about 13 s gives an npm error, ENOTEMPTY. A later try works | an SSH machine without OpenChamber |
| Windows: Redo right after a corrected word brings the correction back until the next letter | correct a word from the menu, Ctrl+Z, Ctrl+Y |
| Five rare shapes of pictures written as HTML in Markdown keep wrong gaps after `9d1519773e`. Its author did not write down which | a Markdown document with `<img>` in unusual places, by a pair with React |
| A long link in a narrow message chip overflows | a prompt with a long URL in a narrow window |
| Toggling a comment from a quote, pinning a chat into a folder | the menus of both |
| The item preview draws itself again every 0.3 s | a draft of the repair in `packages/ui` is `ui-referenceCache-stable-fallbacks.patch` in `~/.openchamber-nsh/salvage` |
| Below 1510 px the Work status card or the right panel overflows | narrow the window slowly |
| Machines path field: Enter, Escape and focus | the add project dialog on another machine |

## Phones

Phone work is parked ([not in this cut](not-in-this-cut.md)). Known there: Select commit in Git closes at once; leaving Settings by Back can lose typed text; the first tap on a line number opens a comment field; extension pages miss attachments and background actions; the New session tap and the Add project drag; the publish sheet's heading; Download and Share missing in the picture viewer of the iOS and Android apps; a second long press right after a menu closed; a second Back within 0.4 s of closing the workspace panel; dialog sheets in the iOS and Android apps ignore the keyboard's height and the bottom safe area.
