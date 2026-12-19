# UI blocks

## Ownership

An assistant reply can carry fenced `openui-lang` blocks. This module owns the catalog of components those blocks may use (`catalog.ts`), how a block is parsed and drawn (`UiBlock.tsx`), and the text that tells an agent how to write one (`guidance.ts`). The Markdown renderer decides where a block draws (`MarkdownCode`, `MarkdownUiBlock`); `replyBlocks.ts` finds the blocks of a settled reply the way the renderer does and says whether each one asks something, and `replyAnswer.ts` reads the answers, for the chat and for the Open decisions list (`../work-status/DOCUMENTATION.md`); the session-knowledge runtime on the server delivers the guidance (`packages/web/server/lib/session-knowledge`).

## Invariants

- Assistant replies and their image exports draw blocks: `MarkdownRenderer` sets `uiBlocks` for the `assistant` variant, and a subagent call's expanded row draws the subagent's reply the same way (`ToolPart`). Copies keep the source. User messages, reasoning, other tool output and documents show the fence as code.
- Block Markdown follows the chat's double-tilde rule for strikethrough, so a path such as `~/a/~ b` stays literal. Plain-text fields such as `KeyValue` do not parse Markdown.
- The catalog in `catalog.ts` is the one source for the parser, validation and the agent's signatures of the built-in components. An extension's component never takes a catalog name or one an earlier extension holds. After changing it, run `bun run --cwd packages/ui ui-blocks:generate`; `guidance.test.ts` fails while the server copy is stale.
- A finished block that has any parser error, an undefined name, state, a query or a mutation, or no `Stack` root draws nothing but its source and a short note. A name defined but never reached from `root` is no error: the tree is built from `root`, so the definition took no part in what the block shows or asks, and the block draws with a muted line under it that names the unused definitions (#7170). Their contents are not checked: an undefined name inside an unused definition is not reported, because lang-core resolves names only from `root`. Refusing it dropped a whole form over a forgotten `Button` the form never needed. One exception: a reply's block with no fields, Buttons or expressions that is not cut short draws its sound parts and says what it lost, under the block. A block never shows with parts silently dropped.
- While a block streams, a node keeps drawing its last props that parsed against its schema; a node that never parsed draws nothing.
- Fields and Buttons act only once a block is finished and has somewhere to answer: an assistant reply that has settled, or a page whose call still waits. Anywhere else they show disabled.
- A page takes one answer: a press answers the waiting call at once, and the block freezes.
- In a reply a press only chooses. A decision is the buttons of one card whose title no other card in the block shares, named by the title; elsewhere, the buttons that share a `value` (buttons without one make one more). Each decision takes one answer: a button, the card's note alone, or both. Once every decision has one, or the user presses "Send chosen", the answers go to the agent in one piece and the block freezes. An answered card without fields folds with its answer and a way to change it before sending. Narrow cards give the title its own row.
- A reply block with fields and no Button has no press to send them, so it gets the "Send" button a waiting form gets and the same Sent / Not sent line. It stays disabled until a field has a value and is gone after the send. After a failed send, clearing every field leaves it disabled and hides only the "Not sent" line, which returns with a value; a block with a frame that answers keeps the line. A block with any Button sends through its buttons alone, so it gets no second one.
- A primary button is the agent's pick and is tinted until its decision has an answer; then only the chosen button is, with a check.
- One reader decides what an answer is: `readReplyAnswerRecord` returns the validated record of a synthetic message whose `openchamberUiBlockAnswer` passes `uiBlockAnswerRecord`, or null. The chat's `findAnswer` and the Open decisions list both call it, on history messages and on pending inbox items alike, so a record that closes a block in the chat closes it in the list. An invalid or non-synthetic record answers nothing.
- The blocks of a reply are the `openui-lang` code nodes of `fenceReplyUiBlocks(text)`, parsed through the transcript's own remark stage (`getMarkdownProcessingOptions`, so a block inside a `<details>` disclosure counts as it draws), at any depth outside another code fence, keyed by `uiBlockKey` of the node's code as `MarkdownUiBlock` receives it, never of the program with its recovered label removed. Both Markdown engines hand the code with a final newline after the node's value (the hast text of a code block), so the key hashes that; `replyBlocks.engines.test.tsx` renders every recovery form through both engines and compares the key the chat's block asks its draft under with the one the list reads. A block asks when it has a field, a Button or an answering extension frame; a display-only block or one that does not parse draws no question. Bare fences are recovered only after `loadProgramCheck()` has loaded, so a reader awaits it first.
- A short preview of a reply (a pinned message's row, a linked message's chip, a multi-run card, a workflow agent's last words, a suggested plan title, a received message's outline) goes through `readableReplyText`: the words around the blocks, else each block's question, named by `askedQuestion` as Open decisions names a page, else its visible text. It is empty for a block that cannot be read, so the caller picks its own fallback. It recovers a bare fence itself, because a preview has no second pass after `loadProgramCheck()`. Text that goes to an agent or the clipboard keeps the source.
- `@openuidev/lang-core` is a dependency of this private package only, bundled at build time. It never goes into `packages/web`'s dependencies.
- The renderer also runs outside the app, in a page shared with other people (`../../../share-document/DOCUMENTATION.md`), built with the app's stores, runtime and Markdown renderer swapped for small stand-ins. A new import in its subtree lands in every shared page and may need a stand-in there.
- Finished trees pass the runtime schemas even when the parser accepts them: object-literal elements, partial nodes and chart series with a different value count from their labels remain invalid.
- An answer is claimed synchronously before React state updates, because an extension frame can submit twice within one render. Only a failed send releases the claim; an answer arriving through session sync also freezes the mounted block.
- A note sits outside a button Row, which moves as one unit. A note on a Choice belongs to that Choice: it goes out under the Choice's name only while the block still has that field. A tab's content container stays mounted even without a selected tab so an inserted Send remains reachable.
- Ctrl+Enter, or Cmd+Enter on a Mac, in a block's note sends a waiting form through the Send it adds, the same path as that button. Enter alone stays a newline, and a key that confirms IME composition sends nothing. Where the block has Buttons of its own (a waiting form with Buttons, a reply's decision card) the shortcut does nothing: the user answers there by pressing one of them or "Answer with the note only".
- A missing chart point stays missing: lines break there and bars omit it. An isolated point always has a dot because no line reaches it.
- Chart focus and pinned labels clear when streamed edits or tab changes shrink their data, so they never reference removed entries. Pointer exit has a short delay so slipping off a line and back does not make its focus blink.
- The kit's theme variables reach the root before paint and update with theme changes, so blocks share the page's colours on their first frame.
- Choice controls own keyboard focus and stop their click from bubbling to the clickable option row, so one press changes the selection once. Disabling a date field includes its time inputs and menu.
- A second press (click, Enter or Space) on a single Choice's chosen option clears it, a prefilled one too. A field the user cleared overrides its prefill and leaves the answer's `values`, so the agent reads no value for it; its note alone can still answer it.

## Decisions

### Why lead Chat extracts blocks through Markdown

A background message can mix a form with internal notes, quoted examples and unfinished fences. Only closed top-level programs that draw a block belong in Chat. Check them against the same machine's extension list the renderer uses, or Chat drops a machine-only block before it can mount. Keep the original code so the reply key and saved answers agree with Activity.

### Why image exports draw an inert block

Detached exports use `UiBlock` because they have no session provider. Nested Markdown inherits the image purpose, theme and highlighting. Both renderers load before capture; animations stop so bars retain their full size.

Extension frames have no offscreen snapshot, so exports keep their source and diagnostic beside sound built-in parts. A failed chunk also keeps source, and the export goes on ([on-demand imports](../../../lib/DOCUMENTATION.md#on-demand-imports)).

### Why an extension's component is a frame in the block

An active extension adds components to the block's language (`contributes.blocks`): `parseUiBlock` takes the set, and the agent reads their signatures from the session's `openchamber.extensions` entry, which the server formats because `lang-core` stays out of its package. `ExtensionBlockFrame` draws a call in the extension's own sandboxed page, mounted once the block is finished and on screen, and a row that scrolls away gives the frame back and keeps its height. A name without its extension is an unknown component: a reply draws the rest and says what it lost, as with any other broken part. The phone draws extension components like the desktop, with no manifest opt-in: the server teaches the agent their signatures whatever the client, so a phone that left them out lost part of a reply and failed every waiting page that used one (`notDrawn`). Only VS Code, which loads no extensions, leaves them out. In a chat of another machine the components and their pages are that machine's, since its server taught the agent: this computer's extension of the same name neither draws the call nor reads it, and the page gets the rules of a machine's panel (`../../../lib/guests/DOCUMENTATION.md`). Until that machine's list is read, a call says why it waits and a waiting page is not failed; once read, the list stays, so a chat keeps its blocks while the machine is away. Templates over the catalog were the first design and were dropped, since they draw nothing an agent could not write itself (`packages/sdk/DOCUMENTATION.md`).

### Why JSON input is declared per argument

The extension lists JSON arguments in `jsonArgs`. They accept JSON values, which the frame gets as JSON text, or strings, which it gets as written. Other arguments keep their string schema: a chart can read CSV, so converting its array to JSON would give it the wrong format. The frame still receives `Record<string, string>`.

The parser supplies an invalid `null` marker when a string argument has the wrong type. Without the marker, lang-core drops the argument as if the writer omitted it, and a salvaged reply would mount a frame with missing data. The final schema check drops only that call.

Lang-core also marks any object with a `steps` array as an action plan. Before evaluation, the renderer serializes those literals in JSON arguments so the extension receives every step and the reply can still salvage the call. The check distinguishes lang-core's AST tags from plain `steps` arrays so an actual expression still prevents salvage.

### Why OpenUI's language and not our own JSON format

The language streams well: the parser returns a partial tree for any prefix, so a block grows while the reply arrives, and its diagnostics name the component, argument and signature. Positional arguments are the risk for weaker models; the catalog keeps argument lists short and close to OpenUI's standard catalog.

### Why only `lang-core` and not OpenUI's React renderer or component kit

`@openuidev/react-lang` brings devtools with a second lucide version, and `@openuidev/react-ui` a whole component kit (Radix, d3, Markdown, syntax highlighting) that we would override anyway. Drawing the evaluated tree with our own components keeps the look in our theme and the bundle small.

### Why the server gets generated text and not the catalog

`lang-core` has an install-time telemetry `postinstall` script. Bun blocks it, but npm runs it, and `@openchamber/web` is installed with npm. Keeping the package out of the server means users' installs never run it; the server reads a generated copy of the guidance instead.

### Why a reply's answer is synthetic input and not a user message

The choices in a reply's block reach the agent as OpenCode synthetic input with `resume: true` (`replyAnswer.ts`), which starts the agent's next turn without a user bubble. Sending each press as a user message, as the first version did, gave the agent a turn per press: with four cards it answered the first choice and drew the other three again. Collected into one input, the agent gets the whole decision at once. The input's metadata (`openchamberUiBlockAnswer`: message id, block key, answer) is the authoritative record. A block on a waiting `openchamber_render` call answers that call through `/api/openchamber/render/answer`, like an HTML page.

### Why unsent reply choices stay in the current browser session

The reply host saves drafts in session storage so switching threads or reloading does not lose a partially answered block. Drafts are scoped to the runtime, directory, session, message and block. Sending successfully or loading a recorded answer clears the draft. Closing the browser session ends draft retention; waiting pages and exports do not use this storage.

A restored draft can be sent again after a send whose response was lost, so the synthetic input's ID is kept in session storage under the same scope (`stableReplyInputId` in `answer.ts`). OpenCode admits an input ID once, and a retry with the same ID returns the first admission: the block gets one answer and the agent one turn.

### Why Table draws as a Markdown table

A `Table` in a block becomes a GFM table string drawn by the chat's Markdown renderer, so it gets the same column fitting, copy and download as a table written straight into a reply; a second table implementation drifted from it in every detail. Cells escape the pipes that would split them and keep their own backslashes.

An array in a cell is a history. The table supplies a local replacement for its marked text in both the app and the shared page. The sparkline keeps its readings as accessible text for copying. An ordinary cell with the same numbers stays text. Stat takes history separately from the displayed value and delta, so a single number never implies a trend.

### Why text with a block stays out of a collapsed Activity

Text the agent wrote before a later step counts as a step, so a collapsed Activity used to fold it away, blocks included: a showcase of eight blocks followed by one question showed only the question. `getShownPages` lists such text with the pages, so it stays in view like them (`message/parts/DOCUMENTATION.md`).

### Why blocks and HTML pages share one visual kit

Chart series colours, badges and their tones, legend dots, bars on their track and boxes come from `../lib/visualKit.ts` in both a block and an HTML page an agent draws (`message/parts/htmlRender.ts`). They drifted apart before: a mockup page coloured its first series with the theme's accent while a block drew a fixed blue, and a badge was a pill on a page and a square in a block. The module holds the values (`kitVariables`, `chartSeriesColors`) and the CSS (`KIT_SHARED_CSS`); a page carries both in its document, a block sets the variables on its root and the CSS is added to the app's document once. On a page the kit's variables alias the public `--chart-N` and status names, so a page that sets its own recolours the kit too. A visual change to one of these goes into the module, never into one side.

### Why charts look the way they do

LineChart puts a single series' latest value and change above the filled curve. Several series share a scale including zero. Hovering a line briefly or pressing a legend entry brings that series forward. The crosshair still shows every value. A missing reading breaks both the curve and its fill.

BarChart puts one series between its labels and values where space permits. For several series the label and values sit above separate full-width tracks. Overlapping bars hid the smaller result. Long units appear once in the header. Only an explicit `whole` allows a sum and shares. Two to six distinct, non-tiny parts can use a ring. Similar, missing or numerous parts stay in the list.

Heatmap uses a common scale across rows. Waterfall calculates each running total from signed changes, including crossings of zero. Gantt uses offsets on one time axis so overlapping work stays visible. A tap pins a reading without committing a form answer. Entrance motion runs once and respects reduced motion.

Stat and Progress were picked the same way. A Stat is a tile: label, large value, and its change as a kit badge with an arrow from the sign and the agent's tone; a Row of Stats is a grid of equal columns, so the last one on a wrapped line does not stretch. A Progress shows its percent on the right (never 100% before it is done) and the count beside it unless the max is 100; a done bar turns success-green with a check.

Steps use a quiet connector, a status mark and an optional duration beside the title. The current mark stays still because blocks can remain visible for a whole session. Only an explicit `todo` reads as faded and unstarted, because a flow an agent draws to explain an architecture used to look like a progress bar that had stalled (#6606).

A Choice uses Radio or Checkbox and highlights the full selected row, including its description. A single Choice's options look like radios but are toggle buttons (`aria-pressed`, `Radio` with `deselectable`) in a plain group: users wanted to take a pick back and answer with the note alone, and a radio that unchecks would tell a screen reader something false. Text fields and notes use the app's Input and Textarea.

A DateInput is the scheduled task editor's calendar and time field (`components/ui/date-time.tsx`), not a copy, so the 12/24-hour and week-start settings hold in both. A Slider is the voice settings' slider with its value beside the label. A field the agent prefills (a Choice's preselected options, an Input's text, a date), or a slider's starting point, is part of the answer until the user changes it, normalised to what the answer carries: a date field holds a time only when it asks for one, a slider starts on a step its thumb can stand on, and a Choice keeps only labels it offers (one for a single Choice, the first known). A block that shows a recorded answer draws that answer alone, without the prefill under it, so a field the answer left out stays empty instead of showing what the agent suggested. Details folds a section under its title, as Markdown folds `<details>`; its fields stay mounted while it is closed.

The chat is where a person and an agent decide things together, so the catalog has controls for what they decide (a date to schedule, an amount, a section to read later), not only what an agent needs to show code. Switches stay out: a Choice with several options already asks several yes-or-no questions.

A Callout is a tinted banner only for a warning or an error, with its title in the tone, as the git and MCP banners are; a note, info or success is an icon and text with no box, since five tinted boxes in a reply read as stripes. KeyValue is two columns, labels and values at the end, joined by a dotted leader, as the shortcuts dialog lists keys, and stays narrow so the eye does not cross a wide reply. A long value wraps inside its column: in one flex row a wrapped label or value kept its box wider than its lines, and the leader stopped short of the text; moving the value to a line of its own left it dangling under the label. A tab's content sits in a tile under the strip and frames what it holds as a card does. A Table inside a card or tab spans it without its own frame or column lines; a Table elsewhere, and every table written in a reply's Markdown, stays the chat's table.

### Why a waiting form always offers a note

A form an agent waits on (`openchamber_render` with `ui` and `awaitAnswer`) shows "Add a note" whether or not the agent asked for one. Users pick an option that is close but not exact and need to add conditions to it ("the minimal fix, with a regression test"); the question tool only takes an option or free text instead of it. Agents do not reliably add such a field themselves, so the form does. The note sits before the form's last run of buttons (`noteSlot`), so it is written before one of them is pressed, and reaches the agent as `data.note` and as the last line of the summary. On a form without Buttons of its own, Ctrl+Enter (Cmd+Enter on a Mac) in the note sends it, the same as pressing the added Send, so a note can be written and sent without leaving the field.

A page whose question is its buttons also takes the note alone: once the note is open, "Answer with the note only" joins the button row as an `outline` button ahead of Decline and sends `data` without `button` ("neither, ask the author"). Without it the user who liked no option had to decline the page and type the same thing in the chat.

Each Choice takes a note of its own, behind an icon right after its label, in any form that can answer (a waiting page or a reply). A form of three questions with one shared note made the user write "about the second one: …", and users stopped the agent to say it in the chat instead. The note opens under the Choice's options and closes again when left empty. It reaches the agent as `notes` under the Choice's name, in a page's `data` and in a reply's answer, and in the summary or reply text right after that question's answer. A note with no option chosen answers that question: a reply's field-only form counts it as a value for its Send. Only Choice gets one: an Input already takes free text, and a date or a slider with a condition attached is a question the agent should have asked as a Choice.

An HTML page an agent waits on gets the same "Add a note" under it, outside the frame, since agents rarely draw one. The note joins whatever the page sends through `openchamber.submit`: the last line of the summary, and `data.note` when `data` is null or an object without its own `note` (an array, a primitive or the page's own `note` stay as the page sent them, so the note lives only in the summary there). "Answer with the note only" sends `{ note }` without a press inside the page. The fullscreen view shows the same note and buttons, bound to the same draft. Merging in the chat keeps the server's answer contract unchanged. The page's summary gives way to the note line when both would pass the server's 500 characters, and `data` stays as the page sent it when the note would push it past the server's size limit, so a note never turns a valid answer into a rejected one.

For the same reason a waiting form with no Button gets a "Send" button after the note. Only a press answers a page, and an agent that wrote two Choices and no Button left the user with a form that could not be sent while the agent waited on it.

A reply's block with fields and no Button gets the same "Send": with no Button it has no decision, so nothing would ever send its fields, and the user was left picking options that went nowhere. An empty answer would start an agent turn with nothing in it and freeze the block, so the button needs a value. It leaves after the send because a block read back after a reload would otherwise show a dead control beside Sent. The failure line needs something to retry: with the fields cleared, "Not sent. Try again." would point at a disabled button.

In a reply each decision card takes its own note. Its toggle is an icon at the end of the card's buttons, so a card is no taller until the user wants a note; the note opens above the buttons, and "Answer with the note only" takes the icon's place at once, disabled until the note has text, so the row does not shift while typing. A note alone answers the card: the user can say "not like this, ask the author first" without picking an option that does not fit.

### Why a waiting form steps through Tabs and has no Pages component

Users wanted several questions one at a time, as the question tool asks them. Agents already split such a form into Tabs, so in a form an agent waits on each tab but the last gets Next, and a form that ends with Tabs and has no buttons of its own gets its note and Send on the last tab, where Next stood. A `Pages` component drawn like the question tool's dock was built first and dropped: it was Tabs with other navigation, and every component costs a line in the guidance every session reads. In a reply, or on a page that only shows data, Tabs keep only their strip. Next moves focus to the tab it opens; otherwise the next Tab key leaves the box, and on the second-to-last tab focus is lost when Send takes Next's place. Next sat at the end of the tab the reader left, so the new tab can start above the viewport: focus does not scroll, and the Tabs ask the timeline to bring their start into view (`openchamber:tab-step`, `lib/scroll/DOCUMENTATION.md`). The first draw and the tab strip never ask. The host's own controls, such as Decline, stay under the block, so a form can be declined from any tab. A form whose answering frame sits in Tabs keeps its note and Send under the block too: Send appears with the note's first letter, and moving the note into the tab then would take the field away mid-word.

### Why a titled card is one decision whatever its buttons' values say

The guidance asks for one `value` per item, but in the triage benchmark four of five blocks gave every option its own value ("#6101: investigate", "#6101: defer"). Read by value, each button was a decision of its own: no card folded, and the answers waited for every button of every card to be pressed. A card is the item in the guidance's own words ("a Card per item, a Button per option"), so its title names the decision. Two cards that share a title fall back to their values, so they never merge into one answer. A page keeps telling buttons apart by value: it answers on the first press, and the agent reads `data.value`.

### Why an answered card folds

A triage of five cards was a wall of buttons in which the undecided cards were hard to find. A card folds once answered, so what is left to decide stays open. The answer and "Change" sit below the title when the card is too narrow to show them side by side without squeezing the question. The recommended button is tinted rather than marked by its text colour, which did not read as a recommendation; with the chosen card folded, a tint no longer looks like a choice already made.

### Why an `<openui-lang>` tag, an `openui` fence and a bare fence draw as a block

The guidance reaches the agent inside XML context tags, and some models reply with a valid program wrapped in `<openui-lang>` tags. Others label the fence `openui` or omit the label entirely. `taggedBlocks.ts` recovers these as `openui-lang` fences before an assistant or subagent reply renders. The `openui` alias changes only the opener, including in quotes. Other labels such as `text` keep the block as source. Tags and fences inside other code fences stay literal. Fence boundaries come from the Markdown parser, so ending a quote or list also ends its fence. Image exports keep a prompt's fences as source.

An unlabeled fence is eligible only at the top level, outside lists and quotes. When its first nonblank body line is `openui-lang`, recovery moves that label to the opener if the first statement below it starts with `root = Stack(`. Both `//` and `#` comments may precede that statement. The label signals that the agent intended a block, so the renderer does the full parse with the extension catalog and can show source and diagnostics if the program is broken. Other unlabeled fences use the streaming prefix check or, once closed, the on-demand parser.

For chat replies the original body reaches the renderer with a recovery marker in the fence metadata. The renderer drops the label from the program it parses and keeps it in the key for the saved answer, draft and retry. The parser already accepted some of these fences before recovery was added, so changing that key would reopen answered forms. Lead Chat validates the cleaned program but forwards the original unlabeled fence so it gets the same recovery when drawn.

### Why a subagent's reply draws its blocks

A subagent writes blocks like any agent, and its reply reaches the chat as the output of the subagent call. Shown there as tool output, the block was its source with a header and line numbers, and on a phone users read it as a block that failed to draw. The expanded call row draws the reply's blocks and recovers mislabelled ones (`taggedBlocks.ts`) as a reply does. Its Fields and Buttons stay disabled: the subagent has finished, and nothing would take the answer. Keeping the source, as for other tool output, was the alternative; the maintainer chose the drawing.

### Why a block that cannot be drawn shows its reasons and folds its source

A block with an error shows the parser's reasons and a folded "Source". The source used to show in full under "Its source:": a form of several options filled the reply, and the reasons were nowhere, so users read it as a crash of the whole feature. On a page the chat sends those reasons to the agent, which usually draws the page again at once; the failed page's status line says it went back to the agent, so the two pages in a row read as a retry.

### Why a reply's block draws without its broken parts and a form does not

One bad part used to cost the whole block: GLM wrote two charts and a table, then a `Details("Method notes")` with no children, and the user got an error in their place. A `Details` with no children is not an error at all now and draws nothing, since it holds nothing to lose. A reply has no second try, since the agent has finished and never hears of it, so a block that only shows things draws what is sound, with the reasons and the folded source under it. A form stays whole, because a form that lost an option or a button takes an answer to a different question. A form is told by its calls as the parser reads them, so a string or comment that only names a field, such as `Text("Press Button( to continue")`, does not make one; where a fence outside strings or a quote that does not close cleanly makes that reading unsure, any mention of a field counts. A page stays whole too: its reasons go back to the agent, which draws it again. Repairing each mistake in the program was the alternative; dropping the broken part handles all of them.

### Why a named argument gets its own error and stays unsupported

Signatures print as `label: string`, so agents write `Choice("a", [...], label: "Pick")`. The parser reads `label` as a variable and the value as one more argument, and its errors ("takes 4 arg(s), got 5", "Undefined names: label") never name the cause: agents repeated the same call. A finished block with errors is scanned with the library's tokenizer for a key where a call takes an argument, and that one error replaces the rest, since a key shifts every argument after it and the others mislead. The scan also reads what the parser skips, such as comments, so it counts only when the parser reports an excess argument or the key as an undefined name. A reply's block that keeps its sound parts lists this line under them. Supporting the keys was the alternative; the language's spec binds by position and the guidance says so.

### Why a stray quote gets its own error

A `"` inside a `"..."` string ends the string there, and the parser reads the rest as code: the words become extra arguments or undefined names, and an odd last quote opens a string that runs to the end of the block. Its errors never name the quote, so the agent had nothing to fix it by (#7491). When a finished block has errors, `escapeStrayQuotes` escapes the quotes that look stray and the block is parsed again, only to compare: the hint goes first, followed by the errors that escaping would still leave, in the words the next try would report them. If none go away, or the escaped block is still cut short, the parser's errors stand. The escaped program is never drawn, since repairing is what the reply rule above leaves out.

Matching token shapes was the alternative; it hid unrelated errors, since a string followed by a word is also what arguments without commas look like (`Badge("x" tone)`). So text between two strings counts only when it touches one of the quotes, and not when its brackets are unbalanced: escaping would then swallow part of another call along with its errors. Text glued to quotes on both sides is scanned as text even when it holds a comment marker, as in `"Open "#7500" now"`; other comments are skipped. A missing closing quote can still read the same way, as in `["Keep, "Drop"]`, which is why the hint says a quote may be missing. The agent gets the hint in English (`STRAY_QUOTE_ERROR`); the block and a shared page show it in the reader's language.

Known gap: a stray quote in an object value, as in `Steps([{title: "Run "build" first"}])`, gets no error from lang-core, so the cut title draws without a hint.

### Why a call left open at the end of a line gets its own error

While a `(` stays open, lang-core reads the lines that follow as further arguments of the call, so one missing `)` on the `root` line swallows every statement below it: the errors report excess arguments, undefined names and a cut block, and none names the line, so two sent pages drew the same broken `root` twice. When a finished block is cut short, `closeDanglingCalls` records a candidate for the sole call open at a line end that a completed value just ended — before the line's trailing comment, so the insert stays in code — and cancels it when that call closes, so a call a model wrapped over lines keeps no candidate; a surviving call then takes its `)` at its recorded spot, the call still open at the end of the source included. Only a `(` right after a name counts as a call: a `(` that groups, as in `root = (Stack([...])`, never takes the inserted `)`, and the parser's errors stay. A repair that leaves a call open, or whose insert would leave the next code line as anything but a new statement (`a = Text("first"` followed by `+ "second"`), is dropped too: that line was more of the call, and lang-core would skip it. The hint replaces the errors only when the repaired program parses clean, and the repaired program is never drawn: lang-core skips lines that are not statements, so a bad insert can look clean, and a repair that discards text is worse than the parser's report. A cut string, an argument cut at a line end and an open `[` keep `INCOMPLETE_ERROR`, which says what happened.

### Why OpenUI's state, bindings and actions are left out

The language can declare `$state`, bind fields and run action plans. Each needs a reactive store and its own security review, while a question needs only fields whose values a Button sends. A finished block that declares state, a query or a mutation is invalid.

### Why Card requires a title and not an optional first argument

Arguments bind by position, so a missing first argument cannot express a titleless card. An empty title preserves the position of the children.

### Why guidance shares vocabulary and not repeated signature details

Every render-enabled session reads the guidance. The catalog supplies argument
order, optional markers, lists, object shapes and enum values. The compact
signatures omit simple scalar annotations. Shared rules explain child lists,
tones and chart data once. Keep examples parseable. The decision example belongs
with the asking rules so leads get only their own way to ask.

### Why loaded renderers and parsers stay cached

The first visible block loads its renderer, and the first extension block loads its panel, keeping session sync and extension UI out of ordinary Markdown loading. Loaded renderers survive virtualized remounts, and the extension parser is reused for the same catalog because every streaming update parses again while catalog changes are rare.

### Why extension frames retain height and use inline padding

Remembered measurements restore a virtualized frame's height before its page loads, keeping the chat from jumping. Inline zero padding overrides the kit's later `.oc-box` rule so padding does not consume the requested frame height.

### Why the block reads its own directory

Blocks render both in replies and on agent pages, where a reply's Markdown context is unavailable. The block resolves its directory independently for nested Markdown.

### Why embedded styles override the shared kit

Tables inside cards need important utilities because the Markdown table rules are unlayered. Kit badges keep their own width inside flex columns so the column does not stretch them.

### Why numeric rendering preserves values and controls rounding

Tables and stats preserve the agent's numbers, with narrow-space grouping in every UI language because the agent's language can differ from the UI's. Progress multiplies before dividing so floating-point error does not turn 29 of 100 into 28 percent; slider starts clear float noise so the answer matches the thumb.

### Why axis ticks use indexed steps and bounded generation

Each tick is computed from the first and rounded at the step's precision so accumulated float noise and large bases do not merge distinct ticks; very small steps use significant digits beyond the fixed-decimal threshold. Finite data can approach `Number.MAX_VALUE`, so overflow falls back to the data bounds and a tick limit bounds generation.

### Why chart dots use HTML and steps use their own layout

HTML dots stay circular while the SVG stretches, and chart time stays left to right in every UI language. Steps switch to a column when a row cannot fit because sideways scrolling hides later steps. Plain divs avoid surrounding Markdown list styles.

### Why source updates reset failures without remounting

A new source clears a drawing failure while preserving a working tree. Streaming updates therefore keep the user's selected tab.

### Why answer summaries omit send controls and keep full data separately

A form's Send and a lone button beneath fields only dispatch the values, so naming them adds no answer information. The server limits the summary's length, while the answer data retains the full values.

### Why the Open decisions list scans fresh server pages and not the loaded window

The list must find a block however far back it sits, and the loaded window and its cache hold only the tail of a long session (`coversHistory` says when they hold all of it). The list therefore reads the session's messages from the server, newest first, each time it opens, and keeps only the blocks, answers and page calls it finds, never the text. Sync events are reasons to read again and are never the content: a text delta changes nothing, a text part that ends or a tool call that settles asks for a coalesced re-read of the newest page and the inbox. The alternative, deriving the list from the loaded messages, was dropped because it shows "none" for any block the window has not loaded, which is the wrong answer exactly where the list is most needed.

### Why a block is open until its answer is sent

The issue's own words: a decision is open until its answer has been sent. A choice picked but not yet sent, or a card folded with its answer awaiting "Send chosen", still counts as open, because the agent has not seen it. An answer admitted to the server inbox while a long turn keeps it pending already counts: the inbox read feeds the same reader, so the row leaves at once and stays gone after delivery, which turns the pending item into a history message with the same id. A failed inbox read gives "unknown" for every block that has no answer in history, never "open".

### Why a forked session lists an answered block as open

A fork copies the messages under new ids, but the copied answer record still names the original reply's id (`openchamberUiBlockAnswer.messageId`). The chat's card asks for an answer under the fork's own reply id, finds none, and draws the block answerable again; the list reads the answer through the same reader and reaches the same result, so it lists the block as open. Measured live on a fork of a session with an answered card: the fork's history held the synthetic answer pointing at the source's reply id, and the fork's card showed enabled buttons without "Sent". This is a known limit shared by the chat and the list, not a defect of the list: remapping copied answers to the new ids is a change to the fork, not to the reader.

### Why a block that needs the extension catalog is checking and not none

A reply parses in salvage mode, so an answering extension frame beside a broken display part still draws and still asks. The built-in salvage check knows only built-in answer calls, so a block that does not parse cleanly without extensions, or that parses with parts dropped, can only be judged with the machine's extension blocks. While that catalog loads the block is "checking", and when its read failed it is "unknown". A block the built-in catalog settles never waits. VS Code loads no extension blocks, as the chat does, so nothing waits there.
