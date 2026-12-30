# Chat Message Parts: Rendering Architecture

This folder contains renderers for chat message parts (text, tools, reasoning, placeholders) and shared tool presentation helpers.

Use this doc when you ask an agent to change tool/header/description behavior.

## High-level flow

- Message parts are rendered from `MessageBody.tsx`, which composes `body/` (`useAssistantRenderedParts.tsx` draws the assistant rows).
- There are two tool rendering paths:
  - **Static tools** -> `StaticToolRow` in `ProgressiveGroup.tsx`
  - **Expandable tools** -> `ToolPart.tsx`
- Shared tool icon mapping is centralized in `toolPresentation.tsx` (`getToolIcon`).

## Which file controls what

- `ProgressiveGroup.tsx`
  - Contains `StaticToolRow`, the compact one-line row of a navigation tool.
    The file keeps the name of the grouped Activity block it used to hold.
  - Both renderers use `staticToolDetails.ts` for file targets, offsets and skill labels.

- `ToolPart.tsx`
  - The entry of expandable tool rows (shell/edit/write/question/subagent + fallback). It only composes: it picks the row for the call (`BackgroundShellToolPartContent`, `SubagentToolPartContent`, `ShellToolPartContent` or `ToolPartContent`) and wraps it in `ToolPartErrorBoundary`.
  - The pieces live in `toolRow/`: `ToolPartContent.tsx` is the row (header title/description/diff stats/timer, with `useToolRowTiming` and `useToolRowOpenActions`), `ToolExpandedContent.tsx` is the expanded body, `toolDescriptions.ts` builds the row's text, and the output views (`ToolScrollableTextOutput`, `JsonToolOutput`, `CommandOutput`, `DiffPreview`, ...) are one file each.
  - If you want to change expandable tool layout, edit in `toolRow/`.
  - A question call's expanded body reads the answers the tool recorded in its result metadata (`answers`, one entry per asked question) before the reply text, and the text parse stays the fallback for a call that carries none. The tool writes each answer between quotes without escaping a quote the reader typed, so the reply alone cannot say where an answer ends. Older calls without that metadata keep the previous best-effort text parse unchanged: an answer holding a quote, or a quote followed by a comma, can still split or merge there. An answer the reader left blank shows as `chat.htmlRender.unanswered`, which the component must pass into `questionAnswersForCall`, so the pure module keeps no i18n hook and no English default; the fallback parse never relabels what the tool stored.
  - A subagent call is an ordinary tool row, rendered through `SubagentToolPartContent`: shine and a live duration while it runs, the final duration (red on failure) once settled, and an open action that shows the child session. Expanded, it shows the prompt and the result. The row never reads the child session's messages; the child's own chat is where its work is shown.
  - An explicit follow-up uses that same row, name and open action, and folds with the turn's work like the first call. A background follow-up shows its prompt when expanded. Its result and duration are unknown, so it has no timer, Stop or empty-result message. Work Status continues to show one child.
  - While a call owns the running child, the row has a stop action. OpenCode 2.0.23 has no route that cancels a subagent job; interrupting the child ends the job as cancelled, which the agent reads as a failed subagent and tends to restart. `opencodeClient.stopSubagent` therefore first admits a non-resuming synthetic note (`subagentCancellationNote` in `@/lib/opencode/subagent-run`) that explains the cancellation as the user's stop without forbidding the work, and interrupts the child only once the note is in. A call the note names reads `stopped` instead of failed (`toStoppedSubagentPart`) when the stop fell between its start and end, so an earlier stop of the same child never relabels a later failure. That moment comes from the note's ID, because delivery moves the note's `time.created` past the end of the call. Drop the note once OpenCode reports a user cancel itself.

- A `todowrite` call (OpenCode's experimental todo tool) is titled with the localized name of the Work Status section that keeps the session's list ("Tasks"), and its description is that section's count with the item in progress (`1/4 · ...`, cancelled items out of both). Opened, a finished call shows the list it set in the agent's order (`TodoWriteList.tsx`), with the section's status icons (`components/chat/todoStatus.ts`), in place of the input JSON and the text answer, which only counts the same items again. A running or failed call keeps the plain input.

- `taskToolModel.ts`
  - Owns subagent output preparation and child identity parsing. `toolRow/subagentChildSession.ts` resolves the call's child identity.
  - A subagent's `state.metadata.sessionID` is the preferred child identity from progress/result updates. Legacy part metadata and output IDs remain readable, then a non-empty `state.input.sessionID` identifies a resumed child when those IDs are absent.
  - If none of those sources names a child, a running call may infer one from child sessions created at or after the call start. Candidates must belong to the parent, match the requested agent when the session has one, and remain unclaimed by sibling calls. A unique candidate is accepted; when several remain, the call description must uniquely match the child title. Ambiguous calls stay unlinked. Inference never pairs children by sibling order or status.

- `toolPresentation.tsx`
  - Shared icon mapping for tool names (`getToolIcon`).
  - Used by `ProgressiveGroup.tsx`, `toolRow/ToolPartContent.tsx`, and `ToolOutputDialog.tsx`.
  - A direct call matches the full name first, with dots read as underscores, so
    `github.search` keeps the git icon. Only then does the last segment count,
    and only when it names a real tool (`isKnownTool`): `runtime.read:2` is a
    read, `notion.search` is not a file search. A Code Mode call passes
    `scriptCall` and matches its full name alone, because there the part before
    the dot is the tool's namespace and not a provider prefix.
  - Row titles use `toolRowName`: `runtime.list_dir:2` reads "List dir". Tools
    of the `opencode` namespace keep the raw name, since the last segment of
    `opencode.session.rename` no longer identifies them.
  - Takes an optional extension rule (below) whose `icon` wins when the sprite carries it.

- Tool names, per-tool input/metadata fields, and the row description are owned by `@/lib/opencode/tools`. Branch on its predicates (`isShellTool`, `isSubagentTool`, `isFileChangeTool`, ...) instead of comparing tool names here; v2 has no `state.title`, so a row's description comes from `toolDescription(tool, input, metadata)`. Every v2 built-in answers from its own input before its result lands: `patch` from the `*** Update File:` headers of its text until `metadata.files` arrives, `skill` from its `id`, and the `opencode.*` namespace tools (`session_rename`, `session_move`, `models`) from their title, directory or search; `getToolMetadata` resolves a namespaced name by its last segment.

- Extension tool presentations (`contributes.tools` in a guest manifest)
  - The registry is `lib/guests/tool-presentation.ts`: `useGuestToolPresentation(part.tool)` / `resolveGuestToolPresentation` return the first matching rule of an active guest (exact `match` beats a suffix wildcard; first extension wins) or `null`. Rules are compiled once per catalog array. Both renderers resolve `toolAccents` separately for the displayed call. Only the label takes the accent. Errors and headings shared by multiple calls keep their usual styles.
  - The lookup always gets the **full** tool name OpenCode reported (`jira_search`); `normalizeToolName` still feeds every built-in switch, so built-in behavior is untouched when there is no rule.
  - A call made through Code Mode is looked up under the name a direct call of the same tool has. `useShownToolPart` reads the one call of a finished `execute` part (`soleDirectCall`), whose name `directToolName` turns into the direct one: every `.` becomes `_` (`example.findings` → `example_findings`), the way OpenCode builds both names from the namespace and the tool. When an active rule matches, the row is that tool's, with the call's arguments as its input, so every hook point below applies as it does to a direct call. Output, metadata and status stay the script's: `{output.…}` and `table` read what the script returned (the tool's answer when the script returns it; anything else degrades like an unexpected output of a direct call), and `{metadata.…}` reads the script's `toolCalls` and `truncated`, because Code Mode does not pass the tool's own metadata on. Everything else keeps the script row. A running script does because it can still make another call, and a row that was the tool's would turn back into a script row mid-run; the one switch at completion keeps the row mounted. A script with several calls and a call no rule matches do. A failed call or a failed script does: the call's own status is not `completed`, or `metadata.error` is true and the output is the error, while the part reports `completed` either way, so only the script row shows what went wrong. A call to Code Mode's own `search` or `fetch`, and one whose direct name is a built-in tool's (`OPENCODE_TOOLS`), does too: neither is the tool a rule for that name was written for.
  - Hook points, each falling back to today's code when the rule is `null` or silent on that field: icon (`getToolIcon`), header title (`title` template, else `name`, else `getToolMetadata`), header subtitle (`subtitle` template replaces both the description and the justification text), and the expanded body (`output`: `text` / `code` / `json` / `markdown` / `table` / `card`, checked at the top of `renderResultContent` and inside `ToolScrollableTextOutput`; `auto` keeps detection). A `table` whose output is not an array or `{ items: [] }` falls through to detection, and so does a `card` with nothing to draw.
  - `inputCode` shows a nonblank string from a named, own input field as literal code, above the default input preview and result. The shared row body uses the same wrapping and height cap as `execute`. `hideInputPreview` affects only the default preview; the renderer does not rewrite the call's data.
  - `GuestToolTable.tsx` draws a tool-output table with bounded, wrapping cells, capped at 200 rows with a count line.
  - `output: "card"`: `resolveGuestToolCard(rule, output)` in `lib/guests/tool-presentation.ts` decides everything shown, and `GuestToolCard.tsx` only draws it. The data is the parsed output alone; no extension code runs and nothing is fetched.
    - An object is one card. An array, or an object with an `items` array, is a list: one row per item from the same templates with `output` bound to the item, the first 200 items, then a count line. A row shows the label, the title, the first field that resolved, the status and the open control, and never a link.
    - A value is missing when the path is absent or holds `null`, a blank string, an object or an array. A part none of whose placeholders resolves is hidden. A card or row with no label, title, status or field is not drawn; a link or an open item alone does not make a card. With nothing to draw the answer is `null` and the output shows as it would without the rule.
    - The status tone is the `tones` entry whose key is the rendered status text, exactly; any other status is neutral.
    - The link (`renderGuestToolLinkUrl`): a template that is one `{output.…}` placeholder takes the output's string as the address. A longer template is an address the manifest wrote around values: every placeholder has to resolve, each value is percent-encoded so it stays inside the path step or query value it was written into, and a value that makes a `.` or `..` path step gives no link. A value in the host keeps its dots; the manifest schema (`packages/sdk/src/tool-presentation-schemas.ts`) admits a placeholder there only as whole labels, so it cannot be joined to host text the manifest wrote. `{settings.<id>}` reads the extension's saved integration setting from the catalog row (`toolLinkSettings`, compiled into the rule as `linkSettings`), so a changed setting redraws open chats through the catalog. Either way the finished address passes `safeHttpsAddress` (parses, `https`, no user name or password, at most 2,048 characters) and the `href` is the parser's own spelling of it. It opens through `ChatExternalLink`, like every other address a tool row shows.
    - The open control (`card.open`): `item` resolves like `title` but no value is cut; with nothing resolved, or more than `GUEST_ITEM_TOOL_MAX` characters, there is no control, as the link gives none over its cap. A row's button is named by the manifest label and the row's label, title or first field, so a screen reader tells the rows apart. A click hands over `{ kind: 'tool', tool: part.tool, value }`; `part` is the shown part, so a Code Mode script's one call gives the same `tool` as the direct call. A dialog extension opens through `openGuestWithItem`; a rail panel through `openGuestFrameSurface` with the folder of the card's own session (`useChatColumnDirectory`), which sends the item to the detached panel window when the panel is detached and otherwise opens the panel here and waits for the frame's receipt. A failed open (the panel never took the item, or the detached window did not answer) is the `chat.toolPart.cardOpenFailed` toast, only for the latest click on that extension. A waiting item that a second click, a claimed link or the extension's own `openSurface` replaces is not a failure: the item store resolves it as `superseded`, the result carries `superseded: true` (also across the detached window's reply), and the card stays quiet, because the panel did open with the newer item. `useCardOpener` draws the control only where the panel opens, with the checks `runGuestLink` uses before its toasts (`guestPanelOpensHere`, `guestPanelHiddenHere`) plus, for a rail panel, a session folder that `useFrameSurfaceInView` accepts (the live form of the view checks `openGuestFrameSurface` refuses on: a chat pinned beside the view, or in the detached panel window, showing another folder than the view; or a page covering a panel docked at the bottom): a control that only explains why nothing opens is noise on every card, while a claimed link in text has to answer a click either way. Only when it draws a control does it resolve a package SVG icon, once (`useGuestIconSource`) and every row draws that one source through `GuestIconMask`, so a 200-row list fetches the icon once. On a coarse pointer the row button shows its label and both buttons are at least 36px tall. Like the other controls in a tool row, it keeps pointer-down and click from reaching the row.
    - Every text on a card or row comes from the tool or the manifest, so each takes `dir="auto"`, and the ones that fill their line align with `oc-ui-start-align`: an English name in an Arabic interface keeps its own order and still lines up with the rows around it.
  - Hosted and Capacitor mobile use the shared renderer and catalog without a panel opt-in; the open control there follows `panel.mobile`. VS Code marks the guest catalog unsupported.

- `toolRenderUtils.ts`
  - Core classification helpers:
    - `isExpandableTool`
    - `isStaticTool`
    - `isStandaloneTool`
    - `getStaticGroupToolName`
  - If a tool should switch between static vs expandable, change it here.

- `ReasoningPart.tsx`
  - Thinking block UI (`ReasoningTimelineBlock`), summary + optional duration.
  - Assistant and notice rows in the DOM transcript draw their own disclosure headers. They share text cleanup, summary formatting and the measured `ReasoningBody` with the React disclosure.
  - Live reasoning displays throttled partial paragraphs, so an expanded trace does not stay empty until a paragraph finishes. The 100 ms throttle limits updates; assistant answer text retains its block-level reveal.
  - The collapsed header keeps up to 400 characters of the summary in the DOM; CSS truncates at the real row width. A per-row measured character budget was rejected because a ResizeObserver per row would re-render the chat on every frame of a sidebar animation, the cost `useWorkStatusVisibility` records.
  - The collapsed header text is `markdownToPlainText` from `@/lib/markdownText` through `getReasoningSummary` in `reasoningPresentation.ts`, which the React disclosure and the native assistant and notice rows share; its rules, the rejected parser alternative and the fence-pattern cost live in `lib/DOCUMENTATION.md`. Code spans and fences reach the header verbatim, so an underscore or a comment inside them survives, and emphasis is unwrapped only where the renderer would apply it.
  - Presentation titles accept inline content. `TimelineNotice` uses this for completed compactions, appending the recorded `providerID/id` in the description color (also on empty-summary rows). Attribution comes from the stored compaction message or `session.compaction.ended`, never the current session selection. Running, failed, and older model-less compactions have no attribution. Custom presentation headers can shrink and wrap long identifiers; ordinary thinking rows retain their existing layout.

- `engine/native/rows/turnFold.ts` (relative to the chat folder)
  - Draws the header of the turn's fold: one line and nothing under it. The
    row build (`unifiedRows` in `lib/turns/timelineRows.ts`) decides when a
    turn has a header and which of its work rows show; those rules are in the
    turn projection document.
  - The line says Working while the row is `live`. After that it says Worked
    and what the turn did the way a group line does
    (`engine/native/rows/lines.ts`), counted over every call of the turn, the
    answer's own included, except notices and the pages shown in place. A
    settled turn with nothing to count says Thinking. When the window left
    items out, the line ends with their count (`hiddenItems`).
  - A click opens or closes the turn's work. An Alt-click opens it with every
    group open.
  - `lib/turns/liveActivity.ts` owns final-answer and interruption boundaries.
  - `lib/turns/liveActivitySummary.ts` derives the changed files and line counts
    from tool results.

- `ShownToolCard.tsx`
  - What a call drawn in place of its row shows (`isShownInPlace` in `@/lib/opencode/tools`): the run a completed `workflow.run` call proposed (`proposedWorkflowRunId`, read from the call's result envelope), the images a completed `image.generate` call saved (`generatedImagePaths`, drawn by `GeneratedImages.tsx` through the chat's Markdown media, so they load lazily and open in the gallery; each has a download above it that saves the file itself at full size through the same grant, with `saveFile.ts`, which a shown page's download uses too), the card of an `openchamber_secret` call (`requestedSecret`), else the page of an `openchamber_render` call. The user is meant to see all of them, so the row that draws one is never folded away (`getShownPages`; `unifiedRows` keeps that row). A form or secret card that asked the user stays out of the fold only while it waits: once answered, answered in the chat instead, or stopped, it is a step like the question tool's card and folds with the turn's work. Kept out for good, every answered form stood at full height above the reply. A settled form right after text the fold keeps in view stays out of the fold as one line saying how it was answered (`SettledAskLine`): with the form folded away, that text and the reply read as one passage with the question gone from between them.
- `SecretRequestCard.tsx`
  - The card an agent asks for a secret on: label, reason, a masked field Chrome and Safari do not offer to save (below), an eye that reveals the typed value for this client only, Save securely and Decline. The value goes to the server through `answerSecretRequest` (`@/lib/secretRequestAnswer`) and never into the call. On a connection that may not carry a typed value (below), the field stays in place but takes nothing, the status line under the buttons says what to do, the card keeps waiting and Decline still answers. A refused answer (answered elsewhere, turn ended) shows a toast and keeps the card. An answer counts as given only when the server replies with its own answer (`{ status }`, saved, declined or submitted); a page, any other body, an empty 204 or a body cut off is a failure that keeps the card, since the call may still wait. Decline answers while a Save is under way, and Save waits for either. Once this client answered, the call shows as its tool row (below). The answer names the session's directory, so a card in an isolated space reaches the space's server, where the call waits and the agent's commands run. A card that waits is brought into view the way a waiting page is (`data-waiting-page`, `dispatchPageWaiting`).
  - `SecretRunCard` is the card of a `secret.run` call (`requestedSecretRun`): the command line as the user approved it (`secretRunCommandLine`, the server's rule mirrored), then one masked field per secret the server still needs, each alone in a form of its own (below), with a dropdown for how long it is kept: "Use only this time" (the default), "Remember in this chat for 10 minutes", "Save for this project" (only when the session is in a configured project, `canSave`) and "Save for all projects" (`canSaveGlobally`); then Run and Decline. While the call runs, the call alone cannot tell its stage, so the card reads the live state: once the server announces the card as waiting (`useIsCallWaiting`, the global blocking-requests index), the card reads which fields to ask and which the chat reuses from the server (`readSecretCard`), so a reload or another device draws the same card. A saved secret shows as a row without a field that says where it is saved (`savedGlobally`): Run confirms it, sending the saved names the card showed, and Forget removes it from where it was saved (`forgetSavedSecret`) and turns the row into a field. A card whose secrets are all saved still waits, so `secret.run` never uses a saved value without that click. The server's `fields` lists the saved names as well, for apps older than saved secrets, which then ask for them; this card asks only for fields that are not `saved`. A field's draft and keep choice are read by own key, so a field named `constructor` or `toString` is a field like any other; read through the object's prototype, those names crashed the card. When a field is set to save for the project or all projects, the line under the fields warns that the value is kept unencrypted on the server, where the user's other programs can read it, in place of the line saying it goes only to the command. Inside an isolated space the server offers neither save. When Run or Forget fails, the card gives its buttons back at once and reads its fields again in the background, so a card another device changed recovers and a read that hangs never holds the buttons. Each button is off only while its own request is under way: Decline answers while a Run or a Forget is, and Run while a Forget or a Decline is; the fields and Forget wait for any of them. Every request a secret card makes ends at a deadline that covers the response's body too: an answer or a Forget at 64 seconds (`WRITE_DEADLINE_MS` in `@/lib/secretRequestAnswer`, above the hub's 30-second call to a machine), a read at the deadline below. A 403 whose body never finished once held Decline off for good. An answer that fails after another answer settled the call raises no error, since the card already shows the call's row. Until the first fields read answers, the card shows every field of the call (`run.fields`) as a field that takes nothing yet, with Run off and Decline live; once it answers, a field still to type stays where it was, a saved one turns into its shorter saved row and one the chat reuses leaves for the reused line, so the card shrinks by those rows and nothing else moves.
  - `SecretForgetCard` is the card of a `secret.forget` with `saved: true` (`requestedSecretForget`): the names saved for the project and for all projects, each with where it is saved, read from the same fields route (`saved`, `savedGlobally`, `savedInBoth`), with Keep and Forget them. Forget them answers with those names, so a secret saved after the card appeared stays; Keep declines. Until the fields read answers, the card holds one empty row, with Keep live and Forget them off: one saved name fills that row, and each further name adds a row above the buttons. A failed Keep or Forget them gives the buttons back at once and reads the fields again in the background.
  - A card of a session on another machine goes through the hub (`secretRoute` in `@/lib/secretRequestAnswer`: `/api/openchamber/nodes/:id/secret/*`, with no directory), which seals the answer to that machine. All three cards read the hub's fields route first, the request card too, so the hub decides before anything is typed: an answerable card names the machine in its privacy line and in the warning about saving, and a card the hub refuses (policy, an older machine) shows the note to answer it on that machine, plus a line asking for the update on an older one (`readSecretCardAnswer`). The request card takes a value only while the machine confirms that the call waits (`open`). A call this window lists as waiting shows its card whatever the read says short of a refusal: the field locked and Save off until the machine confirms the wait, read again every 2 seconds while the machine answers `not_waiting`, Decline live, and the run and forget cards keep Decline or Keep the same way until the fields arrive. For a call that has settled or does not wait yet the machine answers `not_waiting`, and a call this window does not list is then the running tool row, even while the transcript still says the call runs. The end of a wait this window lists (`useIsCallWaiting`) drops the read at once. A wait it does not list (a side column, whose session has no tool view stream) ends without an event, so the request card keeps reading, from 2 to 30 seconds apart. The machine-only note shows only on a 403 (a policy, a window without the machine), a 409 (an older machine, `needs_update`) or a 404 that is not `not_waiting` (a hub older than these routes, a machine the hub no longer knows), whatever their body says. Such a refusal is final. Anything else is no answer, never the note: no answer from the hub, a body that breaks off, a success that is not the hub's reply (an older hub that passes the read to OpenCode answers with a page), a 204, a hub that cannot reach the machine right now (`machine_unreachable`), any other 5xx, a window whose sign-in expired (401, which the app's sign-in banner renews), and any other 4xx. Counting every reply it did not know as a refusal hid Decline for good after a 400, a 425 or a body cut off mid-stream. An older hub that answers with a page therefore keeps the card's field locked with Decline, read again up to every 30 seconds, instead of the note. The card keeps its buttons and reads again, from 2 to 30 seconds apart, for as long as the call waits, back to 2 on a route change; the note in place of Decline once hid the only answer a card had while the hub was briefly out of reach. A fields read gets the connection read's deadline (`nextReadDeadline` in `@/hooks/useSecretConnection`): 8 seconds, twice as long after each read that ends without an answer, up to 64, and back to 8 after an answer or a route change; a read past its deadline is dropped and counts as no answer. The cards read again whenever the runtime endpoint changes (`subscribeRuntimeEndpointChanged`), dropping the old route's note first, so the card shows its fields locked with Decline or Keep until the new route answers (a note from one route once stayed over another whose read hung, hiding them), while a wait the old route confirmed stays, its fields taking nothing until the new route allows a value (clearing it took Decline from a card no waiting list announces), and only the newest read counts, the one after a failed send included, and a Forget answer counts only if no read started after it was sent, so a native app that resumes on another route shows what that route allows, and its Save cannot send the value over a LAN route even with the field still on screen. The forget card names the machine in its title.
  - A typed value leaves only on a connection the window's server allows: HTTPS, the relay or the computer it runs on, the rule Settings' saved secrets use. A waiting card reads `GET /api/openchamber/secret/connection` (`useSecretConnection` in `@/hooks`, `readSecretConnection`), again when the runtime endpoint changes, which first takes the permission away, and after a failed send, in the background so the card's buttons come back at once; a failed send that carried a typed value takes the permission away too, so a stalled read after a 403 `insecure_connection` cannot leave Save or Run live for a second typed send, and `answerSecretRequest` itself sends no typed value on a route whose server refused one. A failed read is read again every 2 seconds, with a deadline that grows while reads go unanswered (`hooks/DOCUMENTATION.md`). The card comes up at once and keeps one layout whatever the read says: the value fields and the run card's keep selectors stay in place and take nothing until the server allows a value, and a status line under the action row, the same height in every state and empty until a refusal, fades in a short line saying what to do, with the full note behind its info hint (`SettingsInfoHint`, which opens on a tap or keyboard focus and is its button's description for screen readers). Hiding the card until the read was judged left a hanging read without Decline, swapping the field for the taller note moved Decline under the pointer, and a note that grew under the action row lifted the whole card in a chat kept at its end, Decline with it. The short line fits one line of a 360 px wide phone in every locale, and a narrower card cuts it with an ellipsis instead of wrapping it. A field that takes nothing ignores changes (an autofill could otherwise replace the draft that a later Save sends). A value its eye showed is hidden at once and stays hidden once the field takes values again, the draft kept. That field turns back into a password field without becoming read-only for the rest of that lock, ignoring changes instead: in Chrome, a field that turned into a password field while read-only (the run card) or one emptied after a form submit (the request card) brought up "Save password?" with the typed value once a Decline removed the card, after a refused Save or Run. Any other field that takes nothing is read-only with the disabled look, not disabled: Chrome takes a password field that turns disabled after a submit for a sign-in that worked, and offered to save the typed secret in its password manager. Run stays off until nothing needs typing. The full note says to use HTTPS or the relay, or to open localhost on its computer (Docker only over HTTPS or the relay), and that an HTTPS proxy must forward `X-Forwarded-Proto` and, unless it runs on that computer in front of an OpenChamber outside Docker, be listed in `OPENCHAMBER_TRUSTED_PROXIES`. Where the server allows no value but the saved connection of the phone or the desktop window has a relay (`SecretConnection.relay`, `findSideRelay` in `@/lib/relay/side-relay`), the fields take a value, no note shows, and `answerSecretRequest` sends that one answer over the relay, for a machine's card to the hub's route as well; it never tries the window's own route, whatever the relay does (`lib/relay/DOCUMENTATION.md`, *Side relay*). When the relay fails, the card keeps the value, Save and Decline, and a toast says whether nothing was sent, the send is unconfirmed or the device needs pairing again. No toast comes once the call has settled or the card is gone: the answer can settle the call over the window's own route up to a minute before the relay gives up. A saved connection with no relay gets its own note, to answer from another window. Decline, a Run that only confirms saved secrets and the forget card's answers carry no value and go on any connection. A typed value goes out only on the route the read was made on (`isCurrentVisit`, with redirects refused), so a window that moved since reads again first. A server older than the read answers 404 or passes the read to OpenCode, which answers with a page, so a 404 or a success without the server's verdict makes the card judge by the window's address: the relay, HTTPS or a loopback host may send. That holds only while the server has never judged the route, by its verdict or by refusing a typed value (403 `insecure_connection`): once it has, the route keeps that verdict across relists and remounts (`hooks/DOCUMENTATION.md`), and only the server's own allow clears a refusal. A read that gets no answer, a body that breaks off, a 401, a 403 from a sign-in layer or a 5xx is read again, and keeps a refusal; a route the window comes back to keeps what its server said, and a new route starts over. Judging a 5xx by the address let a second click resend a refused draft over HTTPS, behind a proxy the server took for plain HTTP. A wrong guess costs a refused send, after which the card reads again. The server refuses a typed value on its own (`insecure_connection`), so the note spares a refused send and does not guard the value.
  - Whenever a secret card asks nothing (OpenCode asks to approve the command, the command runs, this client just answered), it draws the call's ordinary running tool row (`SecretCallRow`, the `ToolPart` component). A finished call is not drawn in place at all (`requestedSecret` and `requestedSecretRun` answer only while the call runs), so it is that row too. The subtitle says how it ended (`secretRowView` in `openChamberToolEnvelope.ts`): for a run, ran, the exit code when it was not 0, a time-limit stop, a program that did not start, declined, not run, then the command line, or in its place the names the server could not save (`notSaved`), so a run that went ahead never reads as a saved secret; for a request, saved, declined or not given, then the label. The expanded run shows what the command printed in the shell row's output block (`CommandOutput` in `toolRow/`), read from the result envelope the agent got, so with the secret values already replaced; a saved request shows its file. A row loaded from history completes its result when it opens, as every tool row does. Secret cards once folded into lines of their own look, which read as a different kind of thing than the tool rows around them.
  - The workflow card (`components/chat/workflows/WorkflowRunCard.tsx`) reads the run from the server's store, not from the call: the plan with its phases, the run's state, and Run and Don't run while it waits for approval, Stop while it runs, Resume after a failure or stop. The card is current after a reload and on every device; a run the server no longer has says so.
  - The run's report arrives later as a synthetic message (`lib/workflows/report.ts`) and renders as one collapsed line in `TimelineNotice`, like a dispatched session's result: a row inside the work when the agent picks it up while working, a turn of its own after an answer.

- `HtmlRenderFrame.tsx` and `htmlRender.ts`
  - A completed `openchamber_render` call that OpenChamber accepted (`renderedPage` in `@/lib/opencode/tools`: `metadata.openchamber.ok` and an `html` or `ui` input) is drawn as the page itself in place of its tool row. A `ui` input is a program in the UI block language, drawn by `UiPageFrame.tsx` with the block renderer; its Button answers a waiting call through the same `answerRenderedPage`, and a program this client cannot draw answers with the errors (`notDrawn`), so the agent can fix it instead of waiting on fields nobody sees. A running `ui` page that does not wait is drawn once the server accepted its call (`metadata.openchamber_render.accepted`, the `drawing` ask), and keeps its tool row until then, so a refused call never shows a page. It reports drawn through the same route once its block stands mounted and the extension catalog is in, or the parser's errors, and the call answers the agent with that; with no report the server answers that the draw is unconfirmed (`packages/web/server/lib/openchamber-control/DOCUMENTATION.md`). The VS Code extension draws the page without reporting, because its bridge has no such route. An `html` page whose own script throws before the page loads, and that shows no control 400 ms after load (a button, field, link, label, `.oc-option` or `.oc-button` tile, or anything with `onclick`, `role=button` or a tab stop), tells the chat through the bootstrap (`script-error`, the first five errors), and tells it again each time the chat says the page waits, so a later page whose state arrives after the frame still reports. The chat hides the empty frame, says the page could not be drawn, and answers a waiting call, or an open later page, with those errors as `notDrawn`; Decline is off while that report is on its way, and when it fails the page keeps waiting with its Decline. A throw after load, as in a click handler, and a throw on a page that still shows a control leave the page answerable. The check cannot see a plain element that only got a click listener, or a form drawn more than 400 ms after load: such a page goes back to the agent, which then redraws it. The report carries no user data, so a page that posts it itself only ends its own wait with errors for the agent. `PageAskStatus.tsx` is the status line both kinds share. A page shown with `answerLater` (`ask.kind: 'later'`) completed its call when it appeared, so `usePageAsk` reads where it stands from the server's later pages (`@/sync/later-pages`, fed by `openchamber:render-later.updated`): an open one takes an answer like a waiting page, through the same `answerRenderedPage`, and the answer, a decline or a `notDrawn` report shows on every client afterwards, with "not delivered to the agent yet" while the server's delivery fails (`undelivered`), in its own element beside the summary, so a long summary cut to the line's width never hides it. A page the server does not keep shows without asking. Nothing waits on a later page, so it is never brought into view and carries no `data-waiting-page` (`pageBlocksTurn`): a toast's "Open session" finds the page the turn waits on, not an older later page. A later `ui` page shows again on every load, maybe before the extension catalog: it reports `notDrawn` only once the catalog is in (`useGuestsStore` status `ready`), so a valid page naming an extension component is not closed for every client. Known limits: the server inside an isolated space refuses `answerLater`, and the VS Code extension shows later pages without answer controls (`packages/web/server/lib/openchamber-control/DOCUMENTATION.md`). While a page waits, it has a Decline that ends the wait without an answer (`declined`); the agent hears that the user declined, and the line reads "Declined". On a `ui` form `DeclinePageButton.tsx` sits beside the Send the form adds, or alone in that row when the agent gave its own buttons. An html page gets it from its answer script, beside the page's last `.oc-button` (the class the tool description gives agents for their send button), so it sits with the page's own actions however long the page is; the page reports whether it found one, and only a page without one gets `DeclinePageButton` under it (and under its full-screen view), after `NoteOnlyButton` when the note is open. Clicking Decline when a non-empty note is typed (the note field on an html page, or the form note or any Choice note on a `ui` page) asks for confirmation before discarding it (`usePageDecline.ts`); when confirmation is cancelled from an in-frame Decline click, the host re-posts `htmlRenderAnswerStateMessage` so the iframe's Decline button re-enables. A decline on its way is posted to the page too (`declining`), so the button that was pressed shows the progress in place of its label, wherever it sits. Afterwards nothing moves: the page's own Decline turns invisible in its row, and under the page the status line takes the place of the last row of controls and keeps its height (`inControls`). While an answer or a decline is on its way the other one is disabled, so the losing click never reaches the server as a stale answer. A refused call keeps its ordinary row, and so does a running one, except an accepted `ui` page (above) and a page that waits for the user's answer (`awaitAnswer`): its call runs until the user answers, so it is drawn while it runs, and it stays with a "Not answered" line when the call ends in an error (the user stopped the turn). A stored running call is not proof that the page still waits (`usePageAsk.ts`, *Why a stored running call is not enough for a page to wait*).
  - A call that shares its page with other people (`share` in the input) is drawn as its card instead of the page, once the server accepted it: what the page asks and one row per recipient with the link's state (`../../sharePages/DOCUMENTATION.md`). A refused or running share call keeps its ordinary row.
  - The page loads through `srcdoc` in a frame sandboxed with `allow-scripts allow-forms` and never `allow-same-origin`, so its script runs in an opaque origin with no reach into the app. `buildHtmlRenderDocument` puts a bootstrap first in the page's head: the theme as CSS variables (`htmlRenderTheme`; the agent tool's description in `packages/web/server/lib/agent-tool/runtime.js` lists the same names; `--chart-1` is the theme's accent and `--chart-2` to `--chart-6` a fixed set per light and dark, `CHART_SERIES` in `../../lib/visualKit.ts`, because the theme's syntax colors made near-identical series; boxes, badges, dots and bars also come from that module, shared with UI blocks), a size report, and http(s) link clicks handed to the host, which opens them with `openExternalUrl`. A theme switch is posted to the page instead of rebuilding it, so the page keeps its script state. Messages are accepted only from the frame's own window. A wheel up or vertical swipe over the page scrolls the chat around the frame while its events stay in the frame, so the bootstrap reports each one its script and its own scrolling boxes left alone (a direction only), and the host raises it on the frame element for the chat's follow (`lib/scroll/DOCUMENTATION.md`); without it a streaming reply kept pulling a reader who scrolled over a page back to the end. Pages are interactive within themselves (tooltips, tabs, sorting).
  - A page that waits for an answer sends it with `openchamber.submit(data, summary)`, which the bootstrap posts as an MCP Apps `ui/message` request (the summary as text content, the data in `_meta["openchamber/data"]`); the host replies with a JSON-RPC result or error that settles the page's promise. The host accepts it only while the page waits and only during a user gesture: a click inside the frame activates the chat window too (`navigator.userActivation`, checked in Chromium and WebKit), and a page that sends on its own does not, even if it skips the bootstrap. The answer goes to the server through `answerRenderedPage` (`@/lib/renderPageAnswer`); a refusal (answered on another device, turn ended) shows a toast and rejects the page's promise. The page learns where it stands from `openchamber.answer`, set when it loads (a JSON script element, so no data can close it) and updated by a posted state message, so a page loaded again after the answer can show the choice. A line under the page says it waits, what was answered, that the user answered in the chat, or that they wrote in the chat before the page appeared (the call returned at once; `render-page.js` in `packages/web/server/lib/openchamber-control/`). The base stylesheet carries ready classes for such a page in the app's look (`.oc-options`, `.oc-option` with `aria-pressed="true"` on the chosen one, `.oc-button`), which the tool description names, so agents do not style their own on every page. `.oc-option` is the app's flat tile (`.oc-tile`: no border, a tone step on the page, a further step on hover) and takes the selection fill once chosen (`--oc-selection`, like a pressed chip), since the accent colour means act, never chosen. Keyboard focus is the app's neutral outline, which takes no layout space. `.oc-button` is drawn like the app's main `Button`: the text colour as its fill and the opaque canvas as its ink (`--oc-ink`). While `openchamber.submit` is on its way, the button the reader pressed last shows a spinner in place of its label (`SENDING_BUTTON_SCRIPT`, shared with `../../sharePages/shareDocument.ts`) and keeps its size. It is sized in the app's rem (`--oc-rem`, read from the root font size, which the interface size setting scales), so it matches the app's buttons at any interface size; `--radius` follows the same scale, and every corner also follows the theme's `corners` (`--oc-corners`).
  - Every page also gets a small kit of ready classes for what agents drew again and again (`KIT_CSS`): `.oc-box`, `.oc-muted`, `.oc-table` (a div around a table: the chat's Markdown table frame, scrolling sideways when wide), `.oc-num`, `.oc-badge` with `data-tone`, `.oc-dot` and `.oc-bar` (colored by `--color`, the bar as long as `--value`), three more `Button` variants on `.oc-button` (`data-variant="outline"`, a soft fill for a secondary action, `"destructive"`, red text without a fill for an action that opens or offers something dangerous, and `"destructive-confirm"`, solid red with black or white ink by contrast for the step that cannot be undone), and form controls drawn like the app's: `.oc-field`, `.oc-input` (the `Input`, matte with a hairline edge), `.oc-switch` (the `Switch` on a checkbox), `.oc-segmented` (the active-pill strip). In 45 pages agents drew before the kit, about a third of the characters were the page's own CSS for these, written anew each time and looking different on every model. The light and dark differences come from `--oc-ink`, `--oc-field-bg`, `--oc-raised-bg` and `--oc-*-text`, which `htmlRenderTheme` computes from the app's `Button`, `.oc-field` and `.oc-raised`; the tool description names the classes and not these variables. A page with its own look ignores the kit. HTML stays for mockups and custom drawings, which no component catalog covers; data, comparisons and questions go to UI blocks (`../../uiBlocks/DOCUMENTATION.md`), because a weaker model's HTML looked different and often broken on every page, while a block draws with the app's own components whatever model wrote it. The block guidance costs about 700 tokens, generated from the catalog, where a full generative UI library's reference ran ten times the size of this tool's description.
  - The row of buttons above the page (annotate, full screen, download) holds the browser panel's "Annotate page" toggle on web and desktop (not phones, not VS Code), so the user can point at an element, drag a region or draw over a mockup and tell the agent what to change; it is how a user reacts to a variant beyond picking it. It runs the same overlay as the Files view's HTML preview through `useFrameAnnotation` (`components/browser/`): the bootstrap carries the same bridge listener as a previewed file (`ANNOTATION_BRIDGE`, on the channel `lib/browser/previewFrameHost.ts` names), which evaluates the overlay's code only when the parent posts it. The prompt names the page by its title, with an intro saying the agent showed it in the chat; the frame's own address is `about:srcdoc`. A page is as tall as its content and often only partly on screen, so the desktop screenshot is the part of the frame that the window and the scrolling chat leave visible (`visibleFrameArea`), and the marks are shifted by where that part starts (`PageCapture.viewportArea`). The overlay's tool bar sits at the top of the page, just under the toggle. The buttons sit in a 24px row of their own above the page, small and without a fill, fading in on hover over space the row keeps: laid over the page's top corner they covered the page's own controls there. Sending the annotation while the page waits for an answer counts as answering in the chat. Only the inline page has the toggle; the full-screen view does not.
  - The app cannot read a selection made inside the frame, so the bootstrap reports it: the trimmed text (at most 20,000 characters), its box in the frame's viewport and a quote anchor, once it settles (on mouse up, or after a pause for keyboard and touch selections), and an empty text when it is gone. The anchor is measured in the page's own `document.body` text stream with the algorithm of `lib/chatQuoteAnchor.ts` (32 characters of context either side, start offset); the host validates it and adds `page: { partId }`. The host clears the app's own selection and re-dispatches the report as a DOM event from the frame element (`message/frameSelection.ts`). Every page owns its menu (`PageSelectionScope`, a `TextSelectionMenu` with `frameSelections`), attributed to the message that owns the render call, so a page works in its message, hoisted into the live turn outside any message body, and full screen; the message-level menu ignores frame events. The menu shows for the selected text with the box translated to app coordinates (re-read from the frame's position while the chat scrolls), and a cleared report hides it unless a comment is open. In the full-screen dialog the menu portals into the dialog's content so it sits above it and its comment input can take focus.
   - One selection at a time: when the menu stops tracking a frame selection (cleared, a press outside, the app selecting text, another page selecting) the host posts a clear message and the page drops its selection without echoing it back; a selection in one page clears the others' (`message/pageQuoteBridge.ts`). Text inputs (text, search, url, tel, email, password, number), textareas and editable content keep their own selections: the page does not report them to the chat, and a host clear leaves a focused editor's caret alone. Checkboxes, radios, buttons, selects and other inputs are not editors, even inside editable content (where Chromium reports them as `isContentEditable`), so focusing one neither dismisses a menu nor protects a selection. Both guards follow focus through open shadow roots because `document.activeElement` exposes the shadow host rather than its editor; a focus move within one root never reaches the document (both ends retarget to the host), so the page also listens for `focusin` on each open root focus has entered. An editor inside a closed shadow root is invisible to both guards, so the guarantee covers open roots only. Escape pressed in the page closes the menu the same way, as Escape does for a selection in the chat: the bootstrap passes it on only while the page has a reported selection and its script left the key alone, so without a selection Escape stays the page's own. It travels as its own message and is never replayed as a key, because a bare Escape reaching the app's key handling would prime the abort of the running turn.
  - Quotes taken in a page persist like reply-text quotes. The host posts the page's marks (id, anchor, focused, number, readOnly) when they change and when the frame loads; the page re-finds each by text and context and paints it with the CSS Custom Highlight API as an accent underline over a light tint (`--oc-quote-mark`), stronger for focus and flash. A draft's number is drawn in an element beside `<body>`: inside it the digits would join the text that quotes are captured and found by. The frame runs the chat's own placement from the source text of `createQuoteCapsulePlacer` (`message/quoteCapsulePlacer.ts`), so that function must use nothing from outside its body. A change in the page places the numbers again only when it is near a quote or moved a quoted line. A click on a mark or its number posts its id and box (an empty id for a click on no mark) and the highlight layer opens the mark popover on click only, since the pointer over a frame is invisible to the app; the popover does not follow scrolling inside the frame. A page mark's popover opens only for a mark of the page that reported the click. Reveal and flash scroll the frame into view and ask the page to scroll to and flash the quote. The frame is as tall as the page, so in the chat the page's `scrollIntoView` scrolls the chat around the frame, which brings a quote far down a long page into view (checked in Chromium with the frame in its own process); in the full-screen view it scrolls the page inside the frame. Anchors without `page` are unchanged; an older client strips `page` and finds no highlight.
  - The frame takes the page's full reported height (at least 48 px; the 20,000 px ceiling only stops a page that grows with its frame), so a page never scrolls inside the chat: a scrolling frame keeps the wheel or a swipe that starts on it, so the chat stopped under the pointer until the page reached its end, and on a phone a frame as tall as the screen left no place to swipe the chat from. A long page reads in the full-screen view too. The page's root font size is the chat's body text size in px (`--oc-text`, from `--text-markdown`, the app's rem and the chat font size setting, so it follows both size settings live and is larger on phones, as the chat is; the setting's scale is read from the store, because a full-screen page sits outside the chat column that carries it, and it is left out where the phone sizes of `mobile.css` override the column, as the chat ignores it there. `--oc-rem` follows only the interface size, so the page's controls keep the app's size); the tool description asks agents to size text in rem or em, so their text scales with it, while px stays fixed. The full-screen view builds the page `contained`, which stops its scrolling at the edges without the elastic bounce. A page that fits its frame gets `overflow-y: hidden` from the bootstrap, so a touch that starts on it scrolls the chat instead of bouncing inside the frame (iOS keeps a touch in any document that can scroll). Media is capped at the column width and sized border-box (`img`, `svg`, `video`, `canvas`, `iframe`, `object`, `embed`), so a page's own `border` on a `width: 100%` picture, and an embedded frame's own user agent border, come out of that width instead of leaving the last one in a row 2px past the frame; with the default content box that was enough scroll to give a page that otherwise fits a horizontal scrollbar it had no reason to show. Content still wider scrolls sideways (`overflow-x: auto`, `overscroll-behavior-x: none`), and the tool description asks agents to give a wide table its own scroll box. A page wider than its frame has a horizontal scrollbar drawn like the app's (10 px, thumb from `--foreground` at the app's 18% and 36%), whose thumb shows only while the pointer is over the frame (#4949): the host posts pointer enter and leave on the frame element, the same hover that shows the buttons above the page, and the page marks its root with `data-oc-pointer`. The page's own `:hover` was not used, because with synthetic input in Chromium it stayed set after the pointer left the sandboxed frame, which runs in its own process. On a touch screen (`pointer: coarse`) the thumb always shows, as the buttons above the page do. The track keeps its place while the thumb is hidden, so hovering moves nothing, and the reported height includes it (the window's height less the root's client height); the tooltip check re-measures when that changes, since the bar can appear without the root resizing. The vertical bar has no width. Firefox has no per-axis scrollbar styles, so both its bars are thin and follow the same rule; Safari on iOS draws no styled scrollbar and reserves no room for one, so there the page looks as before. Only the horizontal bounce is off: `overscroll-behavior-y` stays default, because turning it off would also keep a vertical swipe from reaching the chat. The last height is kept per call and saved (`lib/measuredHeights.ts`), so a row the timeline unmounted, or a chat opened after a window reload, comes back at its size; only a page never measured before starts at 48 px. The reported height reaches down to where the body's content ends, overflow included unless the body clips it, and to the lowest absolutely positioned element outside any box that scrolls or clips. The document's scroll height counts content past the root's box only while the frame is shorter than where it ends, so a hidden tooltip parked below the page's last block (#4940), or a picture taller than the box it sat in, made the frame grow and shrink on every frame, and the text under the page shook with it. The body's scroll height does not depend on the frame's height, so it ends that loop; it misses an absolutely positioned element placed against the page itself, which the element check covers. A measured height less than 1 px off the frame's counts as the frame's own: at a fractional display scale the frame snaps to device pixels, so content sized to the frame (`min-height:100vh`) measured a fraction above any height it got, and rounding up grew the frame 1 px per frame with the chat moving under it. The page keeps the tallest scrollbar height it saw while the bar stays: the window's and the root's heights are both rounded, so at a fractional scale the bar read 9 at one frame height and 10 at the next, and the frame swung between the two. A host that ignores reports within 1 px of the frame would hide that too, but it would also leave a real 1 px change unapplied.
  - A page sized to its frame (`100vh`, `100%`) never outgrows it, so its own height says nothing about the content it hides, and it stayed a 48 px strip. When a page fills its frame and a box in it hides content, the bootstrap asks for a frame taller by the most any box hides. A box that then hides less follows the frame: the height stays, and the box may grow it again. A box that only got taller (its content follows it too, or the room went to a box beside it) gets one more try. Any other box keeps its own height (a fixed list), so the frame goes back and that box is never tried again; without that memory the frame would swing between two heights. The memory is per element, so a page that redraws its boxes on every resize would start over each time: after three failed tries (`HTML_RENDER_MAX_FAILED_TRIES`) only boxes already seen to follow are tried. Two things say nothing about a box and are not held against it. One is a host that makes the frame shorter than when the try began, as a smaller window does in full screen. The other is content that arrives during a try: the height holds until the page has been unchanged for 150 ms (`HTML_RENDER_QUIET_MS`), and the box is then tried again. Counting such a box as following instead grew a page that never stops changing to the height limit. CSS animations and transitions change no element, so they do not start that wait: content that opens with a height animation can stay partly cut off, and a screen with a transition on its own height can stay a strip. Measuring again when an animation ends is no fix: content sized to the frame with a transition then grew the frame without end. A script that makes its content taller than the box on every resize still grows the frame without end, because each try does show less hidden content.
  - The chat does not show a try. The page reports it as `try-size`, and the frame takes that height inside a clipped box that keeps the page's last shown height, so nothing in the chat moves; the next `size` report ends the try. Every scroller is tried, whatever the frame's height, plus a clipping box that spans the frame: a page reopened at its saved height in a narrower chat otherwise kept a scrollbar in its panel. Full screen shows a try like any other height, because its frame shares a column the window caps. There a frame of 200 px or more (`HTML_RENDER_CONTAINED_TRY_BELOW`) tries only a scroller spanning it, so a panel that starts lower can keep its own scrollbar.
  - The chat asks the page for its height (`report-size`) each time it starts listening. A chat the user left stays mounted in a hidden `Activity`: React removes its message listener while the page stays loaded, so a height sent then is lost, and the page, which sends a height only when it changes, stayed a 48 px strip after the user came back. The page answers in its next frame: outside the desktop shell a hidden chat is `display: none`, and a page that measured at once had no layout yet, reported 0 and forgot that its content had changed.
  - After its first report, a page whose height equals its frame's reports nothing, unless that ends a try or the chat asked. The skipped height is not remembered as reported, so the page still corrects a host that applies an older report late. Confirming each height made full screen swing without end when two reports were on their way to the host at once: the page filled either height, so each kept bringing back the other.
  - A frame is transparent (`opacity: 0`) until the page's first size report or its load, whichever comes first. What a new frame paints before the page's own document is not the page, and under a dark theme a page flashed white each time the timeline mounted it again while scrolling. The size report arrives once the page is laid out, so a page with slow remote images does not wait for them; the space is already held at the page's remembered height. Opacity and not `visibility: hidden`, which Chromium may treat as a hidden cross-origin frame and throttle, holding the size report back.
  - The bootstrap moves a tooltip or popup the page positions itself back inside the frame when it sticks out past an edge (`translate`, so the page's own `transform` still applies). Only absolutely or fixed positioned elements that are partly inside are moved; one wholly outside, wider than the frame, or inside a box that scrolls or clips is left alone. Hover counts as a trigger, because a CSS `:hover` tooltip changes nothing in the DOM. The tool description also asks agents to keep tooltips inside the page.
  - In the mobile layout (`useUIStore.isMobile`) the page has no full screen or download: it is already as wide as the screen.
  - Full screen opens the page in a dialog, inset from its edges and as tall as the page up to the window, past which the page scrolls. Download saves the page with the theme it was viewed in; on Capacitor it goes through the native share sheet, and VS Code shows no download because its bridge has no save route for HTML.
  - A page can name an image file on the machine by its absolute path (`renderPageImages.ts`). The page cannot read files, so before drawing it the chat asks the image grant route for the paths the page names (the server checks them against the call's stored HTML; see `packages/web/server/lib/markdown-image-grants/`), reads each through `/api/fs/raw` as a data URL and puts it in place of the path. A data URL, not the asset URL: the asset URL carries the URL auth token, which the page's script would see. The page is drawn once its images are in, never before and again after, since a second draw reloads it and drops what the user typed; meanwhile its reserved space shows a loading line and full screen is hidden, since the dialog would draw the page twice too. The wait has one 30 s deadline for the grant request and every read together, the same as chat markdown's document image reads: past it the page draws with the images that arrived, so a request that never answers cannot leave a waiting page blank with nothing to answer on. A page drawn at the deadline is not remembered, so scrolling back to it tries its images again. The deadline is a plain timer on its own controller (`runBeforeDeadline`), not `AbortSignal.any` or `AbortSignal.timeout`: iOS WebViews before 17.4 lack them, and the throw there would draw every such page without images. The chat sends every path the page names in one request with the page's call id, and the server shows them in page order while their files add up to 25 MB; the agent's tool result names the rest. An image that does not load keeps its path. VS Code reads workspace images through its file bridge, one by one in page order up to the same 25 MB, since no server weighs the page there, and has no temporary-directory images. A page that scrolls away is remembered with its images in place so it comes back without reading them again; remembered pages are bounded by their total length, 100 MB of characters (about a byte each), and past it the oldest go and read their images again when scrolled back to.
  - Clicking a loaded base64 raster `data:image/` `<img>` inside a rendered page opens it in the chat picture viewer (`ToolOutputDialog`, which renders `ImagePreviewCard` or `ImagePreviewPhone`) with the page's other previewable pictures as a gallery in document order. Because the frame is sandboxed without `allow-same-origin`, the bootstrap marks `html[data-oc-image-preview]` (so `cursor: zoom-in` appears only in live framed pages, not in shared or downloaded static HTML), attaches a shared no-op `click` listener to each `<img>` on `DOMContentLoaded` and capture-phase `load` (without a direct click listener on the `<img>`, Mobile WebKit/iOS neither synthesizes `click` nor focuses the `<iframe>` on tap), schedules a one-shot bubble listener on `window` from capture phase (so page click handlers on the `<img>`, `document`, or `window` can call `preventDefault()` or `stopPropagation()` first), skips unloaded or `aria-hidden` images and any image inside or acting as an interactive control (`a[href]`, `button`, `[role="button"]`, `[role="link"]`, `[role="option"]`, `[role="radio"]`, `[role="checkbox"]`, `[role="tab"]`, `[role="menuitem"]`, `[role="switch"]`, `[tabindex]:not([tabindex="-1"])`, `[onclick]`, `label`, `summary`, `.oc-option`, `.oc-button`), and posts `openchamber:html-render:open-image` with only base64 raster `data:image/` URLs (`png`, `jpeg`/`jpg`, `gif`, `webp`, `avif`; never `http(s):`, `svg+xml`, or non-base64 data, so an opaque-origin frame never causes the host document to issue a network request or follow a redirect). The host drops `open-image` messages before parsing unless `document.activeElement === frame` and `navigator.userActivation` is active when supported (matching the submit gate for iOS 15.5–16.3, and preventing an unfocused frame from triggering multi-megabyte regex scans), checks gallery count (100), per-image length (36 MB), aggregate gallery length (48 MB) before running the data-URL regex, and index bounds, ignores the message while page annotation mode is active, and normalizes untrusted `alt`/`title` filenames through `pictureDisplayName` within its 120-character cap (stripping `\p{Cc}`, `\p{Cf}`, and trailing `…`) against the validated MIME type before passing them to the viewer so Download/Share never saves raster bytes under an attacker-chosen extension or flips `isSvgPicture`. Before opening the viewer, the host moves focus out of the `<iframe>` onto a sibling leaf `tabIndex={-1}` element outside the frame (and passes that leaf as `trigger`/`returnFocus`, never a container wrapping the `<iframe>`: Base UI's `FloatingFocusManager` calls `getFirstTabbableElement(returnElement)` when returning focus to a `tabIndex={-1}` element, so a wrapper containing the `<iframe>` would hand focus right back into the frame on close while `userActivation` is still live). Moving focus to the leaf blocks a polling script from reopening the viewer and lets keyboard navigation reach the viewer dialog immediately. Inline pages open through `onShowPopup` (falling back to a local `ToolOutputDialog` kept mounted through its exit animation); fullscreen pages open `ToolOutputDialog` as a nested Base UI `Dialog` above the fullscreen dialog (`z-[70]`), keeping focus trapping, gallery stepping, zoom, and Escape/Back isolation intact.
  - VS Code's webview CSP allows inline scripts but no remote ones, and a `srcdoc` page inherits that policy, so the tool description tells agents to draw with inline SVG or their own script.
  - A page is never folded away, and neither is the text of an earlier step that holds a UI block. The row build finds them (`getShownPages`) and keeps the row that draws them out of the fold, in a running turn and a settled one alike. A page sits where its call ran: the steps before it fold behind the header above it, what the agent did after it is drawn below, and the final answer follows without taking the page into its own row. The alternative moved the pages out of their steps, under the fold while the turn worked and above the answer's first text once it arrived, so a page changed rows the moment the answer landed.
  - A UI page has no selection menu of its own. A quote taken on one by an earlier build carries the source message and render part as its rendering identity (`page: { partId, kind: 'ui' }`), with offsets inside that page, and still reveals: the chat scrolls to the message that drew the page, since a page is drawn in that message's own row.

- `BlockLine.tsx`
  - The vertical connector line left of a collapsible block's body. It is also a click target: clicking it folds/expands the block via its header toggle handler (`onToggle`), or toggles the nearest native `<details>` when no handler is passed (JSON summary sections). Geometry is inline-styled (12px hit strip centered on the 1px line) so it does not depend on compiled Tailwind classes.
  - `BlockBody` is the expanded body of every collapsible block (reasoning, tool calls): the line, a 12px inset from it, 4px above and 8px below. Content inside adds no inline padding of its own, so every block's text starts at the same distance from the line. Tool input and output boxes have no fill on any runtime, so padding on them only shifted text; boxes with a fill (error, LSP diagnostics) and diffs keep their own inner padding, with their outer edge on the inset.
  - Two text roles apply across blocks. Prose, including reasoning, tool markdown and subagent prompts, is upright sans at `--text-meta`. Code, including shell commands, tool parameters and text output, is mono with the code-block line height.

## Current important behavior

### Why the fullscreen page pauses behind the picture viewer

The picture viewer is a nested dialog in React and portals to the app's normal dialog layer. Portaling into the fullscreen page's dialog would put the viewer inside the parent's dimming filter, which also changes the containing block of the fixed viewer. While the viewer is open, only the page frame and its answer controls are inert. The viewer returns focus to the leaf outside that subtree, so focus cannot fall back into the page's frame. Annotation mode blocks picture opening in both page presentations, and a page click handler can remove its image before the bootstrap considers it for the gallery.

### Why editor interaction sends an empty dismissal report

Focusing or clicking a page editor dismisses stale prose menus in other frames
without publishing editor text or clearing its selection. The selection bridge
marks this empty report with `dismiss`; the host clears other registered frame
handles with comment preservation and dispatches an ordinary empty report for
the editor's own menu. An active comment keeps its quote and draft.

Passive empty reports cannot dismiss siblings: clearing a frame can itself fire
`selectionchange`, so treating every empty report as an interaction would clear
the frame that just took focus. The existing forced mouse-up report and a
`focusin` report cover mouse and keyboard entry without hover heuristics.

### Why the agent usage card falls back to monthly money

The card shows the tightest percentage window because that is the cap that can
stop the work. An uncapped OpenRouter key has no percentage anywhere, so the
monthly total would disappear. For OpenRouter only, the card therefore falls
back to the `monthly_total` window, shows its structured spend amount, and keeps
a threshold-zero cap ahead of it. When the total is unknown because one counter
is unreadable, it shows a readable counter under its own label instead; with no
readable counter it shows the total as unknown. Another provider's window named
`monthly_total` keeps the generic rule, since the quota SDK does not reserve
that name. Every provider keeps the
same four grid cells: a spending row puts a hidden empty element in the bar cell
so names, values, and resets stay in their columns for the providers below it.

### Why buttons in message rows use HoverTooltip

A button that repeats in the transcript (a tool row's open action, a code
block's copy and wrap, a table's toolbar) takes `HoverTooltip` from `ui/row-tooltip.tsx`, not
`Tooltip`. A `Tooltip` keeps a root mounted per button, and the list mounts and
unmounts these rows while scrolling, for a tooltip that shows at most once.
`HoverTooltip` mounts it only while that one button is hovered or focused, and
keeps the state in its own leaf, so a hover re-renders no row. It adds no DOM
and needs no provider, so a Markdown block rendered for export is unchanged.

### Why a collapsed user message shares two lines between text and context

Each context item (a quote, a code comment, terminal output) collapses to its
quote line plus a line for the user's comment, so a message with ten comments
stayed twenty lines tall, and with the sticky user header on those lines stayed
over the chat. A collapsed message now gets two lines: the text takes one or
two, and context items get what is left, each shown whole or not at all
(`contextPartsPastCollapse`). The rest waits behind the message's one show more
link, which says how many items it hides. The text wins because it is what the
user typed. Lines follow the chat's width, so `UserTextPart` measures them
before paint, and clamping the block by height would cut an item in half.

### Why a chat quote has no caption

A quote's accent bar already says "this is quoted", and a quote from this chat
has no source worth naming, so its caption ("Quoted from an earlier message")
is read to screen readers only and the collapsed line shows the quote itself.
Code comments, terminal output, pages and PR items keep their caption, since
the file, terminal or page is information the bar does not carry.

When a chat quote carries an anchor with surrounding `prefix` or `suffix` text,
the expanded card and composer row show those 32-character slices muted around
the highlighted quote (`ChatQuoteBody.tsx`) so the excerpt reads in context.
Only the selected quote and user comment go into the prompt sent to the agent.

### Why backslash doubling stops at `.` and `?`

A user message reads as typed, but CommonMark treats `\` + punctuation as
an escape, so `prepareUserMarkdownContent` doubles backslash runs in prose
before the renderer sees them — only before `.` and `?`, which start no
Markdown or emoji construct. Code and formulas keep their source: the
helper parses the message with the bubble's own math and literal-text
plugins and skips fenced, indented and inline code and every math node,
because a doubled backslash shows in code and changes a formula (`\.` is
KaTeX's dot accent, `\text{\.{z}}`). Link targets keep their source too
(`[f](./a\.txt)` points at `a.txt`): only a link's label is prose, and
autolinks, bare URLs, images and reference definitions stay whole. A wider set was tried and reverted
twice: the full punctuation set re-armed intentional escapes (`\*x\*`),
live links, and math delimiters. `:` feeds emoji shortcodes for the same
reason. The next reader tempted to widen the set is re-adding one of those
regressions.

### Bidirectional prose

Every paragraph, heading, list item and quote takes the direction most of its
own words run, so Arabic prose that opens with "React" or another Latin term
reads right to left. `markdown/rehypeTextDirection.ts` sets that `dir` after
sanitation, counting with `proseTextDirection` from `lib/i18n/textDirection.ts`;
inline code, code blocks and URLs do not count, and a nested list or quote
counts apart from its parent. Siblings resolve on their own, so an English item
and a Latin-first Arabic item sit in one list each in its own direction. A list
whose items all run one way takes that direction too, which puts its gutter and
markers on their side; a mixed list keeps the direction around it. A block
without letters keeps `dir="auto"` and `unicode-bidi: plaintext`, and table
cells and summaries keep plaintext. The message root does not select one
direction for all its children. Code widgets, diagrams, math and technical
references remain LTR isolates, including their controls.

Each Markdown table takes the majority direction of its cell prose, excluding
code, and aligns to that side. Cells retain their own plaintext direction and
explicit Markdown alignment. Tables without letters stay left to right.

Plain-text user messages resolve each line on its own: the container keeps
`unicode-bidi: plaintext`, and `plainTextLineDirection.tsx` opens each line with
an empty mark whose CSS-generated LRM or RLM gives the line its majority
direction. Chips do not count. Direction changes must preserve source and copy
text. Disclosures use native `details` and `summary` with a React-owned chevron
that follows the open state.

### Why word majority and not the first letter

`dir="auto"` and `unicode-bidi: plaintext` go by the first strong letter, which
misreads Arabic that opens with a product name. Counting words per block keeps
the first-letter rule's independence of siblings and lines while reading the
block's language. The count is the one `dominantTextDirection` uses for
assembled UI text, a tie going right to left, so chat and interface agree. A
direction for a whole list or message was rejected: it flips English items and
lines in mixed-language content.

### Why plain-text lines get a CSS mark and not a dir per line

A `dir` needs one element per line, and block wrappers change how a selection
copies across lines. A mark drawn through `::before` steers the browser's own
per-line plaintext resolution without adding characters to the text, the copy
or the DOM text nodes.

### Turn footer copy and image

The footer under a turn's last assistant message copies and saves the whole
reply: the text parts of every assistant message in the turn, in order, with
tool output and reasoning left out. `MessageList` hands the earlier text to the
last message as `earlierAssistantText`; per-message copy buttons keep copying
only their own text. Earlier messages may be folded or not mounted, so
`buildTurnImageExportSource` renders each text part through
`markdown/renderMarkdownForExport.tsx`. Whole-message rich clipboard content
uses that helper too. It mounts the same `MarkdownContent` component used on
screen and removes its temporary host after taking the result. Image export
prepares code highlighting with a bounded wait, then synchronously commits the
prepared tokens before cloning the result. Export
disables filesystem probes and media loading, preserves original media source
metadata, and omits controls and authenticated asset URLs.

Rich clipboard output normalizes only its detached result: code and Mermaid source become
semantic `pre/code` with literal source newlines, and media becomes safe text
labels without loaded URLs. This does not modify the live React subtree or
run a second Markdown parser. Ordinary code selections copy raw code;
prose follows the Markdown/plain setting and retains safe rich HTML. The
desktop `openchamber:copy` event follows the same selection policy.

### How a saved image reaches the user

`saveMessageImageExport` (`message/imageExport.ts`) draws a source on the chat
background and hands the PNG to the runtime: the VS Code save dialog, the
native share sheet in the Capacitor app, or a download everywhere else. One
answer's "Save as image" and a selection of several messages
(`messageSelection/`) both go through it. The exporter chunk loads before the
temporary clone is attached, so a slow chunk cannot leave export-only content
in the page. The download goes through a blob URL, because the desktop app
titles its save dialog with the download URL and a data URL would put the
whole image there. A dismissed save dialog or share sheet resolves as
`canceled`: the caller keeps its state and a file-only export shows no toast.
The VS Code bridge waits on its file dialogs without a timeout, since the user
can take longer than a request normally may.

### Why the destination is one setting and not two menu items

`imageExportTarget` is a profile preference shared by the message menu, the
split action, and selected-message export. It defaults to `file` and also
accepts `clipboard` and `both`. An unrecognized saved value resolves to
`file` for both the action label and delivery.
A second menu item would repeat a choice most users make once.

With `both`, the export copies the PNG before opening the save dialog, which
can outlast the browser's user gesture. If copying fails, the export still
saves the file and shows a warning. If the save is canceled, the toast reports
whether copying succeeded or failed.

Capacitor, insecure pages, and browsers without the image clipboard API
hide the setting and use `file`. This fallback leaves the stored preference
available on clients that can copy.

### Why image exports keep prose at the visible column width

The export clone keeps the live message column width, including whole-turn
exports whose source is detached. Shrink-to-fit sizing let the widest line
stretch every paragraph. Code wraps for the image; only unwrappable blocks
grow the canvas. Their clipping ancestors clear both overflow axes because a
hidden y axis makes visible x overflow compute to auto. Non-root ancestors
also release width caps such as KaTeX's `max-width: 100%`; the clone root stays
column-sized so surrounding prose does not reflow.

The canvas uses LTR physical placement while the clone retains its inherited
text direction. Overflow is measured on both edges after releasing width caps;
left overflow adds a physical offset to the clone. Growing the canvas therefore
cannot right-align and move the fixed-width text column in an RTL interface.

Overflow measurement skips hidden and clipped content, including KaTeX's
invisible MathML twin, and tolerates 1 CSS pixel of rounding. Pixel density
falls from 2 toward 0.5 near html-to-image's 16384-device-pixel limit. Beyond
32768 CSS pixels the floor still permits the library's existing squash behavior.

### Why selection cloning follows the Range boundaries

`markdown/selectionRange.ts` owns code-source coverage for Markdown selection,
rootless tool selections, and rich clipboard copies. Native `cloneContents`
retains attributes on partial elements, so full code-source metadata is removed
only from clones whose original content is not completely selected. Partial
elements lie on the two Range boundary ancestor chains; following their
first/last-child clone paths avoids scanning unrelated code blocks and pairing
query results by index. Restored ancestor shells use the same coverage rule.
The live React tree is read-only, and detached copies remain self-contained
after React unmounts. Local selections still read committed token rows; whole
code copies retain the existing full-source policy. Selection capture timing
and highlighting retention are independent of this cloning step.

### Markdown ownership

`MarkdownRendererImpl.tsx` connects Streamdown to the application component
map. Streamdown and React own the ordinary Markdown subtree. Application
components own navigation, file references, media, Mermaid and controls;
`markdown/streamdownPlugins.ts` owns parsing and HTML/URL policy. Screen,
clipboard and image rendering share this configuration. The stable consumer
root is `.markdown-content[data-markdown-content]`; code and table consumers
use native `data-streamdown` markers.

#### Why Markdown consumers use the lazy wrapper

`markdownRendererLoader.ts` dynamically imports the renderer and its imports,
including Streamdown, KaTeX, Pele and the ASCII renderer with ELK.
The web and mobile entry points start that import at boot without making the
first render wait for it.
Components take `MarkdownRenderer`, `SimpleMarkdownRenderer` or
`MarkdownContent` from `MarkdownRenderer.tsx`; a static value import of
`MarkdownRendererImpl` from anywhere in the startup graph pulls all of it back
in front of React's first render. The regression guard is
`components/chat/__tests__/markdownRendererStaysLazy.test.ts`. The
`MarkdownContent` wrapper picks the lazy or the loaded component once per
mount, so content that mounted before the module arrived is not remounted when
it does.

#### Why chat requires double tildes for strikethrough

Single tildes in agent prose often mark ranges such as `5~20s`. Both GFM and
the CJK extension disable single-tilde strikethrough for chat because micromark
merges their registrations. Chat callers and exports pass `singleTilde={false}`.
Documents, file previews, plans, notes and release notes retain the default GFM
rendering, including GitHub's `~text~` in host-authored descriptions and comments.

Fenced `diff` blocks carry a translated Proposal label and a source-copy button.
Completed, bounded patches use the same read-only diff preview as tool cards,
with file names as text and no file actions. Headerless +/- snippets receive
parser-only hunk coordinates; copy and export retain the original source.
Incomplete, oversized or unparseable blocks keep a plain source preview. The
diff stack loads only for a completed block within the tool preview budgets.
Clipboard and image export keep ordinary code markup because the rich diff's
shadow DOM is not part of the detached export tree.

#### Why React owns Markdown updates

Using Streamdown's parsing and component lifecycle keeps screen and export
rules together. A second HTML renderer or a post-render wrapping pass would
split that ownership and require separate state restoration. Preserve
disclosure choices and readable code through stream, settlement and async
highlight updates in the native renderer tests.

Chat parts choose their parser mode on first mount: completed history uses
static mode; a live or not-yet-finalized part uses streaming mode and keeps that
block tree after settlement. A new message/part identity resets the choice.
Assistant media ownership is explicit and independent of parser mode, so static
history keeps the same image grants and remote-media policy. Ordinary static
documents retain local/document media behavior.

Streamdown configuration objects and parser plugins retain their references.
Arrival context values change only with the active flag or committed block
count. Existing blocks keep their initial animation choice. The memoized code
body receives its highlighter directly, isolating token-row traversal from
copy-button state and unrelated presentation context updates. File annotations
retain unmodified token rows; a warm result does not allocate plain fallback
rows. Export source collection runs after commit, not during rendering.

Tables use one React-owned wrapper for the end-aligned toolbar and scrollable
canvas. Streamdown still owns cell rendering; its table wrapper and controls
are not nested under a second toolbar. Copy/download preserves bare URLs in
CSV/TSV and escaped links in Markdown, with copy feedback on the trigger.
Each table measures its body columns locally, with headings excluded from that
intrinsic layout; header-only tables use their headings. React then renders its
colgroup. Short columns keep their width; long columns share remaining space,
with the original 120px minimum. Container resize refits saved widths; content
or font changes require fresh measurement. Inline code wraps only in capped
columns. This preserves the previous sizing policy without a document-wide
decorator or imperative colgroup replacement.

Settled assistant tables at the top level of the main transcript can widen
their scroller into spare chat width; pinned columns keep the message width.
A table reads the nearest scroller that contains it, so retained timelines
cannot borrow another session's viewport. Tables in quotes, list items and
disclosures keep their message-width layout. Chat tables show edge fades for
hidden columns while collapsed; non-chat Markdown previews do not.

Code copy/wrap buttons remain visible without hover. File navigation is enabled
only for settled content with file references enabled; mobile keeps navigation
while skipping filesystem probes. Selection-ending clicks are consumed without
opening a file, and platform-specific Cmd/Ctrl clicks retain external opening.
A `file:` link the click rules do not take as a file, usually a folder, opens
through the runtime's `files.revealPath` (the system file manager), on the same
runtimes where the Files tree shows its reveal action: the desktop app. A
browser client keeps the plain link, since the folder lives on the server's
machine, and so does VS Code, which mounts no Files tree.

#### Why KaTeX is pinned by an override

`@streamdown/math` renders through `rehype-katex`, which depends on KaTeX
0.16, while the stylesheet the app loads (`styles/katex-css`) comes from the
KaTeX the UI depends on. The root `overrides` entry keeps one KaTeX in the
tree, so the markup and its stylesheet are always the same version.

#### Why Mermaid retains synchronous rendering and a separate viewer

Completed Mermaid fences use Pele for SVG and beautiful-mermaid for ASCII with a
100-entry LRU keyed by source, layout width and mode. Screen SVGs reference
semantic CSS colors, so theme changes preserve geometry and the viewer's current
viewBox. Downloads and offline rendering resolve those palette references to
concrete theme colors on the original SVG, never the panned live DOM. Incomplete
fences show source; there is no streaming layout queue or idle-render delay.

React owns the block, scroll container and floating toolbar. The viewer owns
only SVG viewBox interactions. Button visibility does not disable gestures.
New viewers settle for two animation frames and batch all size reads before
viewBox writes; early interaction initializes that viewer immediately. Cleanup
removes pending work and listeners. Preview sizing measures each new SVG once,
prefers content bounds, and uses saved original bounds for its fallback rather
than observing every pan/zoom attribute write. ASCII copy uses the displayed
text; SVG copy uses source, and both show copied feedback.
Fullscreen height passes through Streamdown's intermediate root. Recreated
controllers read saved original bounds rather than the previously fitted or
zoomed viewBox, so reset remains tied to the diagram's original geometry.
Screen SVGs remain visibility-hidden inside their reserved viewport until a
fit with nonzero dimensions completes. This avoids painting the raw diagram
before the two-frame batch runs. Offline exports bypass this visibility gate.

#### Why block edge margins use wrapper-local CSS variables

Nested structural first/last selectors caused subtree style invalidation during
token insertion and virtual row replacement in session-switch traces. Separate
selectors detect the wrapper edge and consume its CSS variable on the content
edge. Each wrapper resets the variables; paragraph, heading and compact-message
defaults preserve interior margins. CSS tracks appended and removed blocks
without dependency patches, additional parsing or imperative DOM writes. Static
rendering keeps its direct-child rules. This CSS alternative still needs its
own browser performance comparison; the explicit-metadata experiment does not
establish its invalidation cost.

Markdown code is tokenized by `@pierre/highlights` on the main thread,
synchronously, in one pass over the whole block with
`MARKDOWN_HIGHLIGHTS_THEME`, so the block paints highlighted on its first
commit. Colors are the `--md-*` variables, so a theme switch repaints through
CSS without tokenizing again. `highlightsLanguage` in `highlightsEngine.ts`
picks the lexer for every consumer: the language's own, a close relative's from
`LANGUAGE_RELATIVES` (`lib/shiki/languageRelatives.ts`, shared with files and
diffs), or plain text. Until the Highlights import settles, the first blocks
show plain text and wait for it. A runtime whose WebAssembly lacks SIMD fails
the import, and code there stays plain text.
A fence tagged `ansi` shows its text with the escape sequences removed and no
colors (`stripAnsi`); the copy button and selection still give the fence's own
source. Highlights has an ANSI lexer, but its tokens drop the escapes and merge
the text around them, so they stop matching the source, and file-path marking
and CodeMirror decorations place tokens by source offset.
`MarkdownCodeHighlighter` keeps four recent streaming results and a 2000-entry,
24 MiB estimated completed-result LRU. Language and the dual-hash content
fingerprint key pure highlighting. A single oversized entry is retained; no
filesystem or runtime-dependent annotations enter this cache. Streaming results
promote to the completed cache when the same source settles. Streaming rows
that match the previous result of the same block keep their identity, so React
skips them. Whitespace tokens may absorb foreground differences but preserve
font/background and decoration boundaries. `MarkdownCode` owns the React token
rows and line numbers, using Streamdown's public container and header. Async
results carry their input and append lineage, so abandoned contexts and shorter
late results cannot replace newer displays. Line budgets remain 1200 settled,
300 open-fence, and 200 in VS Code; a block over its budget renders as plain
rows.
Lexical file-path matches have a separate bounded source cache; confirmation
stays directory/runtime-bound. Empty path results do not trigger another token
callback, and annotations reuse results only within their resolver instance.
Image export awaits the same token path with a bounded fallback to readable
source. The code body reads prepared tokens during render, so the final flush
commits them without DOM readiness markers or an observer.

#### Why pending code retains its last result

Like Streamdown's highlighted body, the code body uses plain text on first mount
and retains the last display while an appended input waits for highlighting,
which happens only until the Highlights import settles.
Replacing the entire block with plain rows between results discarded prefix
identity and repeatedly deleted and recreated highlighted tokens.

A mounted body records the displayed result's actual input after commit. Results
for intermediate append inputs may advance that display even when newer input is
pending, so continuous output does not starve updates. Shorter late results cannot
roll it back. Edits, deletions, language changes and plugin/context changes start
a new lineage; callbacks from abandoned lineages are ignored even if the text
later returns to an old prefix. Exact cached and policy-driven plain results take
precedence. Where Highlights cannot run, the plugin publishes the requested
plain text. This is one mounted component's display state, not a shared cache.

Code views outside Markdown (`HighlightedCode`,
`useHighlightedLines`) take whole-block and per-line HTML from
`highlightedCode.ts`, which renders with Highlights on the main thread and
memoizes by content fingerprint in a 2000-entry, 24 MiB LRU.
`getHighlightedCode` / `getHighlightedLines` answer synchronously for a
highlighted first paint; `highlightCode` / `highlightLines` wait for the import
first. CodeMirror (`lib/codemirror/codeHighlight.ts`) runs Highlights'
`LiveTokenizer` on the main thread, so an edit re-tokenizes only the lines it
changed and colors land with the keystroke. Both follow the same language,
ANSI and no-SIMD rules as Markdown code.

#### Why Highlights runs on the main thread without lineages

Highlights tokenizes without regular expressions, about a millisecond per
100 KB, which is less than a worker round trip; the line budgets cap a block
well below that. Running it on the main thread removes the plain first frame,
and re-tokenizing a streamed fence from its first line costs less than keeping
and matching lineage state. Its lexers are written per language and cannot
backtrack, so no request needs a deadline.

#### Why Highlights is the only highlighter and not Highlights with a Shiki fallback

A Shiki/Oniguruma worker used to highlight what Highlights did not: languages
without a lexer, `ansi` fences, and every language on a runtime without
WebAssembly SIMD (Safari before 16.4). It was rejected for its cost against
what it served. The fallback needed two workers, grammar-state resume for
streamed fences, a five-second deadline with worker restart against grammar
backtracking, grammar sanitization and a second theme format, and the language
list alone put Shiki core and the 614 KB Oniguruma engine on the main thread at
startup. Rare languages now take a relative's lexer or plain text, ANSI output
is plain text, and a runtime without SIMD shows uncolored code. `@pierre/diffs`
keeps its own `shiki-js` fallback for files and diffs.

#### Why the code plugin is the application's and not `@streamdown/code`

The official code plugin runs Shiki and tokenizes both configured themes even
when they are identical. This application colors through one set of CSS
variables, so its plugin runs one Highlights pass and returns native Streamdown
tokens that React renders as rows. Streamdown reads only `getThemes` and
`highlight` from it; its language questions belong to its own code block, which
`MarkdownCode` replaces.

### The turn's fold

The chat has one render mode and one view of a turn's work: parts stream in
and stay in the order they ran. A turn whose work has two items or more gets a
fold header, one line that says Working while the turn runs and sums the turn
up once it settles. A running turn shows its latest six items under the header
and the latest 7 rows of the group still growing; a settled turn shows the
header and the answer. The row build owns these rules (turn projection, *Why
one view and not Collapsed, Grouped and Expanded*). Opened, the turn's rows
stand at the turn's own indent with no side line, height cap or inner
scroller, and runs of calls stay behind their group lines until those are
opened too. Subagent calls alone do not give a turn a header.

The Sorted mode, which folded a turn's work into one block above its answers,
and the Collapsed, Grouped and Expanded activity modes are gone, with the
settings that chose them. A stored `chatRenderMode: 'sorted'` has one effect
left: it stops a stored Expanded mode from turning `keepEarlierReplies` on
(`parseKeepEarlierReplies` in `lib/settings/parsers.ts`).

Rows grow in until the preview fills. Then the oldest calls leave and the
new ones take their place in the same frame. A batch can replace both a
whole step and part of the next step. Growing the incoming calls from zero
after dropping the old ones briefly shortened the group and moved the chat
above it. Shrinking the old calls also cost a layout on every moving frame.

A long turn is several list rows: a row per piece of a step, a step that ran
dozens of calls cut every 24 parts, and a long answer cut between its blocks
(`lib/turns/timelineRows.ts`). The list mounts only the rows near the view.

A final assistant message with `finish: stop` and visible text is the answer.
The messages before it and the final message's own grouped calls fold behind
the header; the answer text and its footer stay out. Intermediate-text summary
fallback and compaction summaries never become final answers. A turn without
a final answer shows its window only while it is the last turn (`isLastTurn`
on its entry); after that it folds to its header. Hidden user
continuations retain the visible-turn mapping established by
`projectTurnRecords`. A notice the timeline skips that separates a `stop`
answer from the next assistant message opens a turn there
(`createNoticeTurnSplitter`), so each answer keeps its own fold and stays
outside it; a notice between steps of one run does not.

Manual expansion survives later metadata updates and timeline virtualization
within the session. Opening or closing the header changes the list's rows and
leaves end pinning to the timeline; it never calls scroll-to-bottom. Folded
work has no rows, so none of it is mounted.

### Why the fold opens and closes by height

A fold does not close a block inside one row: closing it removes rows from the
list's data, and the list keeps the reader's place. The list springs the
height of the region below the fold's header instead (0.20 s, critically
damped, `engine/rowMotion.ts`): opened rows are clipped by the growing box,
closed rows stay mounted under the shrinking clip until it lands, and the
bottom edge is feathered while it moves, so lines dissolve into the rows below.
This plays for a group line or a reply line the reader toggles, for a running
group whose live rows leave by themselves, and for the turn's work when its
final answer lands. A click on the turn's own header changes the rows with no
motion. The earlier approach changed the layout at once and drew 220 ms of
transforms and inert copies over it; it was replaced because the maintainer
wants the transcript to move like opencode-rune's (`engine/DOCUMENTATION.md`,
"Why rows grow in and folds move by height").

When a correction for prepended history would scroll past the end of the
content, the list makes room with a spacer element appended to its content
node and removes it on the next frame (since 3.7.2; earlier versions wrote a
temporary `padding-bottom`, whose CSSOM read-back Chromium rounds, which once
left a phantom tail). A spacer left behind is the same phantom tail below the
last row: `scripts/legend-list-scroll-adjust.test.mjs` runs the installed
controller and checks that the spacer goes on the next frame and on unmount.
Chat padding and scroll policies do not compensate for it.

The Bun patch for `@legendapp/list@3.7.2` floors `roundSize` to the device
pixel grid instead of eighth pixels, mirroring upstream LegendApp/legend-list#536.
Rows the list has not measured yet are placed at the average measured height;
with eighth-pixel precision their positions are fractional, the browser rounds
each `scrollTop` correction, and the remainder is lost on every compensation
pass. A history prepend then leaves the reader's row one to two pixels off
(3.3.10 drifted too; the browser harness passed only because its row heights
happened to average to a whole pixel). The patch covers both web entry points
in ESM and CJS. Drop it once upstream ships #536 or an equivalent, and verify
with `bun packages/ui/tests/chat-history-scroll.browser.mjs`, which runs the
prepend scenarios over several row-height profiles for this reason, each with
the list's average estimate, a per-row estimate (`getEstimatedItemSize`), the
touch layout and both. With the eighth-pixel rounding put back it reports a
1.375 px shift on the third profile, so a run without the patch fails. The
same harness scrolls steadily through rows whose estimate is 40 px too tall:
without the touch layout the list corrects `scrollTop` mid-scroll, with it
(`deferSizeWhileScrolling`) nothing moves until the scroll stops and the
reader's row stays put through the one correction at rest; with the deferral
forced off, that check fails.

The same patch hands out containers in item order while the list's initial
scroll is active, end-aligned included. Upstream reverses them for an
end-aligned start (`renderPriority` in `findAvailableContainers`), so a
freshly opened timeline was in reverse DOM order, and putting the rows in DOM
order then moved nearly every row: each row restyled, and with an accessibility
client on, the transcript re-serialized (about 40 ms on every session open and
switch). Containers render in index order, so rows are in DOM order (what
screen readers and tab order follow) from the first paint, and the sort finds
nothing to move. Since 3.7.2 the list sorts in the layout pass that reassigns
a container (`sortContainerElements`), moving only the rows out of order;
3.7.1 sorted after 500 ms without scrolling, and the patch kept that pass out
of the opening reveal, which 3.7.2 no longer needs.
`scripts/legend-list-dom-order.test.mjs` runs the installed bundles'
allocation code for an end-aligned open.

The header retains its report when expanded and has no hover background. Its
left inset matches the tool rows. Diff deletions use the ASCII hyphen.
The header reports five categories: changed files, codebase
exploration, commands, web research, and subagents. Narrow chat columns only
show file changes. Exploration and research are flags, not synthetic counts.
Subagents count distinct child session IDs; commands count calls, not shell
subcommands. Unknown tools and administrative tools stay in the disclosure
without a guessed summary category.

File statistics come exclusively from successful edit/write/patch tool
results, not user-message summary diffs or the current workspace Git diff.
Unique normalized paths determine file count; renames preserve identities.
Line totals sum performed edits, including lines later removed by another
call. Per-file patches/counts take precedence over a whole-call patch; the two
representations are never added together. Missing or truncated diffs suppress
the line total rather than presenting a partial total as complete. Write input
content is not evidence of added lines. Repeated records of one call count once.

The completed-turn file pills under the final answer (the "show changed files"
setting) use the tool-result file identities, in first-touch order, with paths
as the tools reported them (v2 assistant messages carry no working directory).
Line counts come from each call's patch; a file with no recoverable counts
shows its name alone. Every pill opens the turn diff: OpenCode 2 computes it on
request (`GET /api/session/:id/diff`, `DiffView`'s "Last turn" scope) from the
turn's start and end snapshots, merged per file, so it also covers a `write`
result and the edits a `subagent` made in its child session, which the pills
themselves cannot list. Past four pills the rest wait behind one `+N` pill
that reveals them in the row; the same pill then hides them again. The list is projected once the last assistant message
finished with `stop`, so no tool patch is parsed while the turn streams.

### Why tool rows appear without an entrance

A tool row that arrived while its turn ran used to wipe in over 500 ms and
type its title out. Opening a session whose live turn had over a hundred
tool calls started an animation for each of them, and the switch felt heavy.
Rows now appear as they are, and no list of revealed calls is kept per message.

### Why row icon buttons stay 16px on touch

The quick-open, subagent and image-expand icons in a tool row carry
`oc-row-icon-button` (`TOOL_ICON_ACTION_CLASS`). `mobile.css`
leaves them out of the 36px button floor, which stretched every row carrying
one to 48px. They keep the floor's 36px width, and a positioned `::after`
reaches 36px tall around the icon, so the row keeps its height. The hit area
never reaches sideways past the button's own box: the gap to the label or a
Read row's file path shrinks with the spacing setting, and a wider hit area
took taps meant to expand the row or open the file.

### Why shell commands are smaller than the row

`TOOL_COMMAND_CLASS` sets a command in monospace at 0.95em, because monospace
letters look larger than the text beside them. The row keeps its own line height.

### Why the page kit restates the app's controls

A sandboxed page cannot load the app's stylesheet, so `htmlRender.ts` restates
`components/ui/button-variants.ts`, `switch.tsx` and `control-states.css`; a change
there needs the same change here. The ink on solid red is black or white by the
red's luminance (0.179 is where both reach 4.5:1), computed in CSS so it follows a
page's own `--destructive`; hover and press move the red away from the ink, so contrast only grows. Forced colors drop fills and shadows, so chosen, on
and focused states get system colors and outlines there.

In `SENDING_BUTTON_SCRIPT`, `PB` returns the kit button pressed last, if nothing
was pressed since, and `SB` turns its progress on or off.

### Why the final answer has no divider

A line between the turn's work and its final answer could show only once the
turn ended (`hasStopFinish`): until then the text might be a note before more
tool calls. With room of its own it pushed the finished answer down the moment
the turn ended; drawn in the gap the row above leaves, it sat pressed against
the text. Neither looked right, so the answer follows the work with no line.

### Why media reconnects in layout setup

The content owner survives effect disconnection, while requests and document
object URLs belong to one connection. Layout setup makes that connection usable
before child passive effects resolve sources; a deferred terminal dispose only
covered immediate StrictMode replay and left longer hidden intervals unusable.
Document consumers clear revoked URLs before paint and load fresh ones through
the same owner.

### Why a drawn page reads the app's fonts in a passive effect

A page's root font size and font families come from the app's root
(`useHtmlRenderTheme.ts`), which the interface size and font settings write in
layout effects (`ThemeProvider`, `useAppFontEffects`). Those run after the
page's host renders, so a read during the render a setting change causes saw
the old values, and the page kept its old size until a theme switch (#5884).
The host reads in a passive effect, which runs after every layout effect of the
same commit; `useAppFontEffects` is a layout effect for that reason. A read one
frame later was the alternative: it works too, but leaves a frame at the old
size and depends on frame timing.

### Why a stored running call is not enough for a page to wait

A page waited whenever its call was `running`. A call stays `running` in OpenCode's storage when OpenCode is stopped under it, so after an app restart the page still offered its buttons and every answer came back as "This page is no longer waiting for an answer". Now such a page reads "Not answered" when the server does not list its call as waiting (`useIsCallWaiting`, the list the answer route itself checks) and its session no longer runs (`livePageAsk`). Requiring the server's announcement alone was rejected: it arrives a moment after the call starts, and after a reload only through the host's snapshot, which a client that cannot place the session yet skips, so a page that really waits would come up without buttons.

### Why a quoted image path may hold the other quote characters

`renderPageImages.ts` stops a quoted path only at the quote that opened it, so a
Windows folder named `chef's` keeps its image; the server's copy in
`packages/web/server/lib/openchamber-control/render-page.js` matches, because the
grant route allows exactly the paths the chat reads. The rule used to stop at
every quote character, which dropped such a path without even a "not shown"
note. A character class cannot express "any character but the one in this
backreference", so the body tests each character against `\1`; a later reader
could otherwise simplify that back into the bug (#6806).

### Why a running shell row reads its output only while expanded

OpenCode has no output event, so every running row that shows output costs one
read a second. A collapsed row shows no output, so it reads nothing; foreground
and background rows and the composer strip's expanded command rows follow the
same rule through `useShellOutput`. Reading the whole output on every progress
update is not an option: OpenCode sends one update, with the `shellID`, when the
command starts.

### Why a running script stays closed

A script with several calls once opened itself while it ran and closed on
completion. Of 1,819 such scripts over three days of the maintainer's work 61%
ran under 0.3 s and 89% under 2 s, so the row opened and closed before anyone
could read it and moved the chat twice. Opening only after a few seconds keeps
the same flash for a script that ends right after that, and closes under a
reader (the maintainer's decision, 2026-12-26).

### Why a shell row leads with the description and keeps the command beside it

A shell call that carries `input.description` shows it first, with the command
in the space left over; a call without one renders exactly as before. The label
(`toolRow/ShellCallLabel.tsx`, `shellCallLabel` in the native rows, classes in
`shellCallLabelClasses.ts`) is one line high and wraps, so a command with less
than its minimum width left drops out whole instead of showing a few letters.
It clips with `overflow-clip`, because `mobile.css` turns a
`flex-1 overflow-hidden` box into a scroller.
Opening the row shows the whole description and the full command. On a phone the
row drops the word "Shell", which its icon already says. The composer strip uses
the same label.

### Why a write row prefers a reported diff to its input preview

A `write` row draws the call's content as a diff preview because the native
tool reports no diff. A plugin that replaces the file tools reports one for the
same call, and the row drew both, so one file's changes appeared twice.
`carriesFileDiffs('write')` answers which tools *produce* per-file diffs, not
which may show one, so the row's gate reads the result's own entries instead of
that predicate. The reported diff wins because it is the only source with
deletions when an existing file is overwritten, and because
`resolveToolQuickOpenTarget` already resolves the row's line from the same
entry. The preview hides only when the result branch actually draws that
patch: an extension's output rule that replaces the result, or metadata whose
diff text is no usable patch (the plain-text fallback entry), keeps the
preview, while a valid patch shown as plain text because of its size still
counts when it carries a hunk header; a long diagnostic in the diff field does
not. Gating the result-diff branch back to edit and patch reopens the
duplicate; `ToolPart.write-row-diff.test.tsx` pins the completed, running,
native, unusable-patch and long-diagnostic cases.

### Message parts

- Assistant Markdown treats raw HTML as inert visible text, including HTML
  inside link text. `streamdownPlugins.ts` applies the restricted rehype policy
  and sanitizer, retaining Streamdown's hardening plugin. Files previews and
  reference descriptions/comments opt into safe raw HTML with `allowRawHtml`.
  Author styles, application classes and active content remain forbidden.
  Restricted disclosures have a dedicated remark parser in ordinary chat.
  A summary that is a single `<h1>`-`<h6>` tag, as GitHub review bodies write
  it, becomes a heading node there, so it renders as a heading in both modes.
  GitHub alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`,
  `[!CAUTION]`) become titled callouts in every Markdown surface
  (`remarkAlerts.ts`, `MarkdownBlockquote.tsx`); the kind travels as a
  generated `data-oc-alert` the policy drops from authored HTML, and copying
  writes the marker back. Item text in the references preview also links
  repository references (`remarkRepositoryReferences.ts`, see
  `components/references/DOCUMENTATION.md`) and draws review suggestions
  (`markdownSuggestion.ts`).
  Safe custom application links keep the app-link confirmation flow; only
  existing session routes qualify as `openchamber:` links. VS Code keeps
  session links inert.
- File references use `markdown/markdownFileReferences.ts`, `MarkdownLink`
  and the code plugin's token metadata. Automatic confirmation runs through
  the bounded, cached stat queue after settlement and never on mobile.
  On mobile, path-looking inline code looks like any other code and asks the
  server only when tapped, without the cache: a file opens the drawer on Files,
  a missing file shows a toast, and a failed request or a name several files
  share shows a different toast (#6056). It carries no `role="button"`, which
  would make it unselectable and 36px tall (`mobile.css`). A surrounding link,
  button or disclosure keeps its tap, and a selection-ending tap opens nothing.
  An answer that arrives after the code left the screen does nothing. Fenced
  code stays inert on mobile.
  Code-path annotations are declarative; unconfirmed tokens stay code.
  Automatic probes skip emails, handles and digit-leading suffixes
  (`user@gmail.com`, `v1.2.3`, `backup.7z`); an `@` after a slash is a path
  (`node_modules/@types/...`) and still links. Clicks on a link keep the broad rules, so a
  file-looking href opens the viewer and never a new window (#3858). In the
  phone shell the click also opens the workspace drawer on Files, as tool
  rows and attachments do; without it the file is staged out of sight (#5486).
  Directory/runtime changes must reject older results. Explicit file links
  retain their navigation behavior independently of automatic probing.
- Assistant media nodes belong to `MarkdownMedia` and `MarkdownMediaContext`.
  A workspace-local or embedded PNG/JPEG/GIF/WebP image outside a link starts
  as a label. Loading requires settlement and proximity to the viewport.
  React updates that node after the picture loads, at most 30rem wide and
  tall. An image-only paragraph coordinates equal-height rows through local
  component state, using image aspect ratios and wrapping at small widths.
  Mixed prose paragraphs keep their normal flow. No label scan or detached
  DOM restoration participates in loading.
  While it loads the label's icon spins; an image that is missing, too large
  or fails validation keeps its label with a warning icon and "Image couldn't
  load" in its tooltip (`data-oc-media-state`). Image attachments, the preview
  overlay and diff images draw through `StatusImage`
  (`components/ui/status-image.tsx`), which shows loading and failure in the
  image's own frame.
  Remote model/tool Markdown images stay labels or links, so a model or a
  fetched page cannot learn when the user read the message. Documents and
  references retain their explicit inline-image policy. A click on loaded
  assistant media opens the shared attachment preview overlay
  with every drawn image of the message as its gallery. The viewer's download
  saves an image's own file: each gallery item may carry `load`, which for a
  message's local image reads the whole file through its grant with
  `runtimeFetch` (`loadMessageImageBlob`), never by fetching the asset URL;
  an item without it saves only from a `data:` or object URL, and a remote
  image or VS Code offers no download. Copying a selection
  writes `![name](source)` from `data-oc-media-source`, never the authenticated
  asset URL. Incomplete image syntax emits no loading placeholder.
  In server-backed runtimes, the first label of a part to near the viewport
  prepares all of that part's local images (at most 12) in one request to the
  grant route, then loads them through the authenticated `/api/fs/raw` asset
  route; the preview prepares again, so an expired grant is renewed. Embedded
  images are validated in the browser and limited to 10 MiB. VS Code loads
  workspace-contained images through its local filesystem bridge and never
  calls the grant route; images outside the workspace stay labels there.
  Workspace-external images, wherever they are on the machine, receive the
  existing path-bound `outsideFileGrant` only when the server verifies the
  exact source in the owning assistant message and the file's signature.
  Effect cleanup aborts the connected media requests and revokes document object
  URLs. Layout setup reconnects the same content owner before child passive
  effects register and resolve sources. Each async operation captures its own
  signal, so a late completion cannot use a later connection. Loaded chat image
  presentation keeps its owner identity; document URLs are resolved again after
  revocation. Runtime changes dispose the old owner synchronously, including
  same-runtime credential renewal. Reconnection also checks the URL resolver
  identity because hidden providers can miss endpoint events.

- `read` and `skill` use compact navigation rows until a failure. A failed call
  expands to show `state.error` even when the full result is unavailable.
  Look up skill IDs and names separately in the transcript directory's catalog.
  An unknown skill shows its ID as text until a file or settings target exists.
  Reading `skills/<name>/SKILL.md` shows the book and opens that file. The call
  remains a read, so Work Status does not count it as a loaded skill.
  A `read` of an image adds a fullscreen icon after the title, placed and
  styled like the open icon of the edit rows; it opens the image with the files zone expanded beside the chat
  (`openContextFile` with `expanded`). Only web and desktop show it: VS Code
  and mobile open files full size already, through the path itself.
- Every other tool, including search/fetch, OpenCode built-ins, custom tools, plugins, and MCP tools, is **expandable** and renders through `ToolPart`.
- OpenChamber's own tools (`openchamber`, `openchamber_*`, and an `execute` script that made exactly one of their calls) use the expandable path. Their result is a versioned envelope (`{ ok, action, data }`, `openChamberToolEnvelope.ts`):
  - The row keeps the tool's name as its title. Once the envelope says the action succeeded, the description is the action's verb from the i18n map (`OPENCHAMBER_ACTION_VERB_KEYS`, "Remembered · Uses bun"); a running, failed, or unreadable call keeps the action's own name (`memory.save`), except that a call still running inside a script already has its verb. An action whose effect depends on its arguments or answer gets a label that is true for each case (`workflow.advance`, `folder.move`, `secret.run`). A history page leaves results out (`toolContentShells.ts`), so the row reads the action and outcome the server kept in the shell marker; without them every reloaded row fell back to `memory.save` until opened.
  - The expanded row draws the action's own view (`OpenChamberToolOutput.tsx`) when `hasOpenChamberView` finds a successful action it knows with the data that view reads; anything else keeps the neutral JSON views, so a changed answer never leaves the row empty. A failed call shows its error message as text. "Show the raw answer" switches to the JSON views.
  - A `browser.capture` view draws the saved screenshot through `GeneratedImages`; the image grant route allows it because the call's own result names it.
  - `lead.brief` accepts file details alone and still reads the full text and individual work updates from older transcripts.
  - A `lead.digest` write returns question IDs. The view reads the changed questions and suggestions from the call. Only historical writes that returned a news count show news from the input, since newer servers ignore that field. Reads and writes from before question cards carry the digest in the result.
  - What the call named (a pull request or issue, a page, a session) is a text row that brightens on hover, with no fill. A web address opens through `ChatExternalLink`, where a link in the chat's text goes: an issue or pull request in the Tracker, a page in the browser panel, as the link settings say. A session opens through the column's `openSession`, so a pinned chat opens it inside itself.
  - Each view ends with one row of quiet text actions (`QuietAction`: muted text that brightens on hover, no fill and no padding, so its icon lines up with the content and no negative margin pushes it out of the row's scroll box, which clips it): where to open what the call made ("Open in Memory", "Open Scheduled tasks"), then "Show the raw answer". An open action shows only where a panel opens beside the chat, never on a phone or in VS Code, and not for an entry the agent saved into or listed from another project, since the panel shows the chat's project.
  - Code Mode reports a call as completed even when the action failed. `script-calls.ts` checks the call's own versioned OpenChamber report and action before using a success verb. For one call a matching result envelope can confirm the action too. A bare `true` confirms nothing. `session.send` shows the target session and prompt from the input even if the script discarded the answer.
  - The view pieces both families share (fields, lists, link rows, the actions row) live in `ToolResultParts.tsx`; the raw switch context and the panel check in `toolResultContext.ts`.
- OpenCode's `opencode` namespace tools (sessions, worktrees, models, MCP resources, schedules, artifacts) run behind Code Mode; an `execute` script that made exactly one such call shows as that tool's row (`soleNamedCall`), titled "OpenCode" with OpenCode's own mark (the `opencode` sprite glyph):
  - The description is the tool's verb once the call succeeded ("Renamed the session · Voice models"), else the tool's name. Success is the call's own status in `metadata.toolCalls`, never the script's: a namespace tool fails its call, and a script can catch that and still finish. History pages keep that metadata, so a reloaded row shows the verb without the result.
  - The expanded row reads the call's answer, the tool's structured output that the script returned (`opencodeToolResult.ts`), against that tool's output schema from the OpenCode repository, and draws it in `OpencodeToolOutput.tsx`; anything else keeps the plain output. While the view shows, the raw input is hidden; the raw answer and a failed call keep it.
- Selecting a JSON summary, tree, or raw view saves that mode in the persisted UI settings. New and refreshed JSON tool outputs read the saved mode across sessions; missing or invalid preferences use Summary. A summary section's chevron turns on that section's own `<details>` state (`JsonSummarySection`), never on an enclosing one, so a nested row that is still collapsed keeps pointing right while its parent is open. A collapsed object row adds a preview of its first two non-identity fields after its label and identity (`{ key: value, … }`, nested containers as `{…}`/`[…]`, empty ones as `{}`/`[]`, capped at 96 characters); the row stays one line and truncates to the available width, and an expanded row shows only its label and identity.
- `ToolPart` defers expanded content after a user toggle, preventing large tool input/output payloads from mounting during the initial chat render.
- A failed `!command` row states its reason while collapsed, after the description and in the error colour, so a red row is not a bare duration. `TimelineNotice` passes it as `failureReason`: for a command that exited on its own, the last non-empty line of its output as the terminal shows it, because that is where sudo or ls prints the problem; for one killed or timed out, one that printed nothing, or one whose output OpenCode truncated (it keeps the start, so the last stored line is not the end), how it ended (`timeout`, `exited (1)`). The line is capped at 300 characters, its tooltip shows what the row cuts off, and the whole line is in the expanded output. An expanded row does not repeat it, because the body already shows the error and output. Agent tool rows get no reason line: a call interrupted by Stop keeps its streamed output, and its last line would read as the failure.
- The rich tool diff preview lives in `ToolPartDiffPreview.tsx` and is lazy-loaded from `ToolPart`. It is the only tool-card piece that imports the `@pierre/diffs` highlighting stack, keeping that stack out of the eager chat startup graph. While its chunk loads (first rendered diff only) the plain-text patch from `PlainDiffFallback.tsx` renders as the Suspense fallback, mirroring the preview's error fallback. Patches over 256 KiB or 2,000 lines skip rich parsing and use a bounded plain-text preview; navigation keeps the original patch. `ToolPart` itself must not statically import `@pierre/diffs` runtime modules or `@/lib/shiki/appThemeRegistry`.
- `@pierre/diffs` highlights with `DIFFS_HIGHLIGHTER` from `@/lib/shiki/diffsHighlighter`: `highlights` wherever WebAssembly with SIMD runs, `shiki-js` otherwise. The library allows one highlighter type per thread and throws on a second, so the worker pool in `DiffWorkerProvider.tsx` and every main-thread `File`, `PatchDiff` and `FileDiff` pass that same value. Highlights has no lexer for some languages, and the per-thread rule leaves no Shiki fallback in files and diffs, so `diffsHighlighter.ts` maps the readable ones to a close relative (templates to HTML, ini-style files to TOML, `.env` to bash); the rest render as plain text. Highlights lexers cannot backtrack, so the JS/TS `template-call` hang from openchamber/openchamber#2587 does not reach diffs. On the `shiki-js` fallback the stack is still unprotected: its `langs` accepts `SupportedLanguages` strings only, leaving no place for a sanitized `LanguageRegistration`.
- OpenCode 2 Code Mode arrives as one tool, `execute`, whose input is a short
  JS script (`input.code`) calling the MCP and integration tools as functions.
  `scriptPresentation` keeps Script for zero calls, names a single call by
  its tool, and summarizes multiple calls as Actions with repeat counts,
  active calls, failures and interruptions. The script can fail independently.
  The row stays one line while the script runs and its summary follows the
  calls; only the reader opens it, and it then stays open on completion (*Why
  a running script stays closed*). A running call has the label it will settle
  on, so the summary only grows; a failed or unconfirmed OpenChamber call goes
  back to its action name. The call running now stays in the summary when it
  is cut to four kinds, and `Running ×N` appears after a second.
  `ScriptBody` uses the turn fold's height spring. Children
  keep their start index across progress updates. Long groups show the first
  eight plus active, failed and interrupted calls until expanded in full.
  Calls have inputs but no general per-call output. Never infer one from the
  script. Shared changes, result and source belong to the parent.
  `metadata.truncated` adds a plain note with `metadata.outputPath` as
  text: the app has no open-file affordance for a path outside the project.
  The status pill says `running a script`, or `calling <tool>` once
  `metadata.toolCalls` names one (`hooks/useAssistantStatus.ts`).
- Running `shell` output falls back to `state.metadata.output` until canonical `state.output` arrives. OpenCode 2.x never fills that field: the only progress update of a call the turn waits for carries the command's `shellID`, and the output stays in the shell service until the call settles. `ToolPart` therefore renders a shell call through `ShellToolPartContent`, which, while the call runs with a `shellID` and the row is expanded, reads the output from `/api/shell/:id/output` the same way a background row does (`useShellOutput.ts`, directory from `sync/background-shells.ts`) and passes it in as `metadata.output`; the settled call shows OpenCode's own output. Its output viewport grows with the content up to `46vh`, then scrolls and follows new output until the user scrolls up; following resumes when the user returns to the bottom. Live output appends or replaces rewritten snapshots as plain text without worker highlighting; finalized output normalizes ANSI terminal controls with a bounded synthetic-cell budget, bypasses the throttle, and receives the normal one-time highlighted rendering.
- A background `shell` call (`background: true`, or moved to the background mid-run) settles at once with `metadata.status: "running"` and a `shellID`; its text is a notice plus an instruction for the model. `ToolPart` renders it through `BackgroundShellToolPartContent`, which rebuilds the part from the command's real state (`backgroundShellPart.ts`) so the row keeps the ordinary shell look collapsed and expanded: while `sync/background-shells.ts` lists the command it is a running shell with a live timer from the call start and an `in background` label, and its expanded output is read from `/api/shell/:id/output` only while expanded, once a second while output arrives and backing off to every 4 s while the command is quiet (`useShellOutput.ts`, starting from the last 64 KiB). Live durations count whole seconds on the shared 1 s tick (`hooks/useDurationTicker.ts`); a finished row shows tenths. Once OpenCode appends the command's completion (a `synthetic` message with `source: "shell"`, see `@/lib/opencode/background-shell`) the row is a finished or failed shell ending at that message, with its real output; the completion message itself stays hidden from the timeline. While it runs the row has a stop action. OpenCode 2.0.19 has no route that cancels a background job, and `shell.remove` reports the command to the agent as an error (`Shell.NotFoundError`, "nothing ran"), after which agents relaunch it; `opencodeClient.stopBackgroundShells` therefore first admits one non-resuming synthetic note (`shellCancellationNote`) for the commands of one session it stops, which explains the coming errors as the user's stop without forbidding the commands, and removes the shells together only once the note is in. The note stays out of the timeline (no context metadata); its `openchamberShellCancellation` metadata (`shellIDs`, or a single `shellID` in notes written before stops were grouped) makes each named row read "stopped" instead of failed. Drop the note once OpenCode reports a cancel itself. The composer's `BackgroundShellsStrip` offers the same stop for every running command of the session and its subagents (see `composer/DOCUMENTATION.md`). Between the two, or before the list was read, the row shows the notice without the model instruction and no duration. The user moves a foreground command (or a subagent the turn waits on) there with `session.background`, which backgrounds all of the session's blocking work at once: the action sits in the status chip above the composer and in the scroll-to-bottom pill (`components/BackgroundWorkButton.tsx`, a sibling of the pill's scroll button), shown only while `useAssistantStatus` reports `working.canBackground` (including a running shell or subagent inside Code Mode `execute`: its live `metadata.toolCalls` list or child progress, a `shellID` or a `sessionID` with `status: "running"`, identifies the blocking job), and on the customizable `background_session_work` shortcut (default `mod+shift+b`; not the TUI's `ctrl+b`, which the composer's macOS emacs keymap uses to move the caret and which is `mod+b` elsewhere). The row then turns into the background row above.
- A foreground shell row has the background row's Stop while its call runs with a `shellID` and `sync/background-shells.ts` lists the command (its directory and command text go into the stop). OpenCode 2.x cannot cancel a call the turn waits for, so `stopForegroundShell` (`foregroundShellStop.ts`) moves the session's blocking work to the background with `session.background`, waits for this call's own settle event (`waitForShellSettle`), and then stops the command with `stopBackgroundShells`, note included, so the row ends as the background row reading "stopped". The index's `background` flag gates neither the button nor the wait: a command first seen in a list reads as background while its call may still wait for it, and a removal before the call settled would make it fail as a foreground call with no completion. OpenCode does not store the progress metadata, so a call read back from history (after a page reload) has no `shellID`: that row offers no Stop, as it shows no live output. `session.background` moves everything the turn waits on, so a parallel shell call or subagent goes to the background too and keeps running there, stoppable from its own row. The stop runs outside React, because the row that started it unmounts when the call becomes a background row; a module-level set of commands being stopped keeps both rows, the composer's background commands strip and an extension's `shellStop` (refused with `HOST_REJECTED` in `PluginPane.tsx`) from sending a second stop. A command that ends before or right after it settles is not stopped. When `session.background` finds nothing blocking (the turn ended while the click was on its way) no settle comes, and after 10 s the stop fails with the usual toast; the same happens when the settle falls into a stream gap, and the command then runs on in the background with its row's own Stop.
- A background `subagent` call settles with `metadata.status: "running"` and the child in `metadata.sessionID`. `useColumnHistory` runs `projectSubagentHistory` on the loaded records before a lead's Chat view filters them. `MessageList` supplies the launch reports to its tool rows and projects its own records for a standalone transcript. Until an explicit follow-up, `SubagentToolPartContent` shows live child activity or the launch report. Reuse preserves that report if one arrived and leaves the launch outcome unknown otherwise. Later reports appear inside the current step or open a turn after an answer. A command with no call row gets a standalone report only when the child started inside the loaded history.
- The result of a session the agent dispatched with `returnResult` arrives as a `synthetic` message with `source: "openchamber-session"` (`@/lib/opencode/dispatched-session`, delivered by the server's `lib/dispatch-results`). A report with `metadata.status: "waiting"` and no `metadata.wakesLead` is not drawn at all: it stays a hidden synthetic message, because that note does not wake the lead and "still waiting" tells the user nothing the lead's digest does not already show, and a busy lead got a column of them. A waiting report the server sends with `wakesLead` (something the child runs waits on an answer, or check-ins could not end the wait) is drawn like any other. Every other result is a background report like a subagent run (`isBackgroundReportEntry`): after an answer it opens a turn, so the woken agent's reply renders below it, and a fork after an answer cuts before it. One the agent picks up while it works becomes a row of the step it followed (`sessionReportPart`, placed by `attachSyntheticContext`), drawn by the same `TimelineNoticeView` inside the step (`inline`, without the column and padding of a timeline row) and by `SessionReportBlock` on the React path. `TimelineNotice` renders it as one collapsed row titled by what the child reported in `metadata.status` (`Session finished`, `Session waiting`, `Session needs a decision`, `Session failed: <title>`), or by how its turn ended (`state`) on older messages and turns without a report; each variant carries its own icon, and only a failure is drawn as one (`components/chat/message/wake.ts`), that opens to the answer as Markdown with an `Open session` action going through `openSessionLink`.
- A finished subagent run row (the report of a `subagent: true` command, drawn by `engine/native/rows/timelineNotice.ts`) carries Revert and Fork. On a pointer device they float over the end of the row's line, on the chat's background, and show on hover or keyboard focus, so they take no row of their own; on touch they stay visible on a row below. The peek surface has neither and the mini chat only Revert. A row opened by another session's prompt ("From session ...") has no such buttons, only the action that opens that session.
- A session notice is a labelled message OpenCode, a plugin or OpenChamber puts into a session: a `synthetic` message with a `description`, or the `system` message OpenCode writes when the session's instructions change. `@/lib/opencode/session-notices` decides which ones the timeline shows (plugin notices, a restart, a `!command` that could not start, a move to another folder), and its header lists every kind, shown and hidden, with the reason; change that list there when a kind turns out to be noise. The rest about the session's instructions (skills, MCP servers, instruction files, "Loaded AGENTS.md") stays hidden as noise. The live `session.instructions.updated` event gets the `instructionSources` metadata OpenCode stores, so a live move reads like one loaded from history. A shown notice draws through `SessionNoticeBlock` as one folded row with an info icon (a `!command` that could not start takes the error icon) that opens to the text the model received. A pull request wake is one line that opens the pull request and does not expand, since its text only repeats the line. An extension wait's wake is titled by the wait and opens to the extension's report (`summary` in the message metadata), which can run longer than the description's first line. The answer to a page an agent showed with `answerLater` is titled by the page and the user's choice and opens to the data the page sent (or the parser's errors for a page that could not be drawn); the row reads the JSON line inside the envelope, because the prose around it is instructions to the agent, and a declined page is one line that does not expand. A background Code Mode script result (`source: "codemode"`) unwraps its `<background-result kind="codemode">` envelope, titles the row by the script's state (distinguishing a completed script whose returned shell result carried a non-zero `exitCode`, a terminating `signal`, or a `killed` reason), and opens to readable fenced output or pretty-printed JSON with newlines preserved; an empty result renders as one plain line. A shell result keeps its output, signal, killed reason and full output path as notice data, and `sessionNoticePresentation` adds their labels in the selected language, so they follow a language switch in both renderers. `attachSyntheticContext` places it: a notice that lands while a step runs becomes a row of that step, the final step included after it answers (the notice came before the step's `time.completed`) and also when a prompt was queued behind the running step; one that lands before the run's first step joins that step, and until the step exists turn projection keeps it in the prompt's turn (`TurnRecord.waitingNotices`, drawn by `TurnItem`), so it shows even when the run fails or is stopped before its first token and the turn stays the live tail. The row is a tool part only OpenChamber makes (`SESSION_NOTICE_TOOL`) that records whether it sits before or after the step's own parts, so the turn's fold windows it with the step's other rows and `MessageBody` draws it as a notice; `streamingTailEntry` puts these rows back before or after the step's live parts, and a turn whose only row is a notice gets no fold (`hasLiveActivity`). A notice after an answer stays its own entry between turns; when a step follows, the last such notice opens that step's turn, as a hidden one did before, and a notice the answer took moves out of it to open that turn.
- Reasoning streaming presentation derives from the live stream phase (`streaming`/`cooldown`), never from missing persisted timing: a cached part without `time.end` is not live, and a part whose `time.end` is set never streams (issue #2020).
- Text that draws nothing takes no space (#5215). `lib/invisibleText.ts` supplies the shared test for whitespace and Unicode default-ignorable characters. Part renderers and turn projection use it for whole parts. `MarkdownStreamBlock` omits an invisible-only streaming block before creating its wrapper; `remarkVisibleBlocks` in `streamdownPlugins.ts` filters top-level source ranges after disclosure reconstruction, including static rendering which bypasses that wrapper. Its source view omits the leading BOM as the parser does, so node offsets still identify the intended text. Both checks use the complete source block, so code fences and joiners inside visible text remain intact. The shared predicate avoids divergent definitions of empty text; CSS `:empty` cannot detect zero-width characters.
- Assistant text parts carry the same part-finalization gate (`assistantTextVisibility.ts`): the block-level reveal (`lib/streamTextCommit.ts`) holds a still-growing part's unfinished block, and the reply takes new text at most every 400 ms, while a part sealed with `time.end` renders in full immediately — including while the turn stays blocked on a pending question or permission ask (#3277).

## Invariants

- Tailwind class names in guest cards stay written in full so stylesheet
  generation discovers them. A card without a title uses its first field as
  row text even when narrow layouts hide the field's own column.
- Chat diffs use a tile-tone background in both themes. Bare canvas leaves
  unchanged lines visually detached from the changed stripes, and syntax
  backgrounds produce a separate pale panel in light themes.
- Virtualized code row height matches the code typography's line height;
  changing either requires keeping the row estimate aligned with actual text.
- Tool navigation actions use the relevant project's directory. A workflow run
  can belong to the session's previous directory after a move; its panel opens
  that directory only once the run is present in the store.
- Scheduled wall-clock values retain their written zone or offset. Converting
  them into the viewer's zone changes the schedule they describe.
- Text shortening respects code points, and UTF-16 budget cuts retreat when
  they split a surrogate pair, preventing replacement glyphs.
- Foreground stop subscribes to settlement before requesting backgrounding,
  since the event can arrive before the route answers. One deadline covers the
  route and settlement together. Stop state survives the row's unmount and
  suppresses duplicate stops across its foreground and background identities;
  a command still running takes precedence over a recorded stop.
- A missing background subagent report leaves an idle child without an answer;
  the launch notice's model instructions never stand in for a result.
- HTML bootstrap theme names and ready classes match the agent-tool description
  in `packages/web/server/lib/agent-tool/runtime.js`. Its annotation listener
  matches `packages/web/server/lib/fs/preview-bridge.js`, its storage
  stand-in (`@/lib/browser/sandboxStorage`) is the same script, and image-path matching
  and weight budgets match `openchamber-control/render-page.js`.
- Bootstrap theme defaults live in a style element so the page's own root rules
  can override them. Theme and answer styles use separate elements so a theme
  replacement preserves answer state. Frame and page color schemes agree to
  keep the frame canvas transparent. In `/btw` (`peek`) the inline frame paints
  the theme's canvas with its alpha removed, because the panel's glass would
  show the blurred transcript through the page. `--surface-background` cannot
  do this: a translucent window sets it to `transparent`.
- Bootstrap insertion ignores raw-text elements and comments while locating the
  document head. JSON embedded in a script escapes `<` so answer data cannot
  terminate the element.
- A page can send any message its bootstrap sends. Keyboard events stay inside
  the frame. Escape can dismiss a selection through a dedicated message that
  never reaches app shortcuts.
- Height measurement scales body layout height into drawn coordinates when the
  page uses zoom. Content already sized to the frame with a scrollbar receives
  no extra scrollbar height, avoiding repeated growth. A grown self-scroller
  retains its added height until a report exceeds it, including reports before
  the host applies the resize.
- Scrollbar hover uses a root attribute so page class rewrites cannot remove it
  and pointer movement does not rebuild the positioned-element set. Popup
  correction uses `translate` so it composes with the page's own transform.
- A legacy image-grant server's 400 response for more than 12 paths retries with
  the first 12. Other failures retain their failure semantics. One failed image
  never prevents unrelated images from loading; a failed grant draws the page
  with its original paths.
- Generated image destinations convert Windows paths into file URLs because
  Markdown interprets a drive prefix as a scheme. Angle-bracket destinations
  preserve spaces, and the grant route compares the decoded path.
- Question rows retain input questions when output cannot be parsed, including
  after refresh when the transient question-card store is gone. Subagent result
  UI blocks render without answer controls.
- Tool-row title selection never opens a file or toggles the row. Nested buttons
  retain Enter and Space. Header quick-open and expanded file actions resolve
  their first changed line from the same patch.
- A completed `edit` without diff metadata can carry its patch in `state.output`.
  `lib/toolChanges.ts` checks for a complete single-file unified diff within
  the preview limits before the renderer can repair loose hunk ranges. The row,
  open actions and turn summary use the same result and the input file path.
  VS Code receives the original patch because the preview normalizes line
  endings and rewrites hunk headers. Only blank context lines that lost their
  space get it back, since the editor's parser skips empty lines.
  File mode lines, extra trailing newlines and those blank lines are valid. An
  empty last line never completes a hunk, because it can be the final newline
  of a cut patch.
  The unchanged gaps between hunks must agree on both sides. Incomplete,
  explicitly truncated or oversized output stays available as text without inferred counts.
  That text keeps diff highlighting. Only output over the preview limits is shown plain and capped.
- Per-file totals win over a raw metadata diff in a tool row's counts. A metadata diff counts
  every visible change once, even in a fragment shorter or longer than its hunk
  ranges. Code starting with `--` or `++` looks like a file header there, so the
  ranges only decide which of the two a line pair is; they never limit the count.
  `readDiffLines` (`diffLines.ts`) makes that decision for the counts, for the
  line quick open goes to and for where the expanded diff starts the next file.
  A pair naming one file (`a/x` and `b/x`, the same absolute path, or
  `/dev/null`) is always a header, so a hunk one
  line short of its ranges does not take in the next file.
  The Worked line stays stricter: it gives no count from a hunk cut short and
  ignores rows past the ranges (`lib/turns/liveActivitySummary.ts`).
- Unknown change counts suppress totals instead of becoming zero. A locally
  captured pending start remains the timer origin when server timing arrives,
  preventing a visible jump; only a new tool identity resets it.
- Live shell reads retain output across failures and retry on the next tick.
  Tool-content completion uses the session's directory for fetching and the
  displayed store's directory for merging. A missing message or a result still
  marked as a shell is a failed completion, and delayed progress feedback avoids
  flashing a loading message for quick requests.
- Secret-field reads retry while the server lists the card as waiting, so one
  lost request cannot leave a valid card hidden. Secret values bypass the
  transcript and agent context.
- User text measures truncation and reports the shared expand control before
  paint. It rechecks after initial turn geometry settles and observes natural
  child heights, since a clamped parent's height cannot report content growth.
  Replacement Markdown children are observed again; click-time clipping decides
  whether expansion still has work to do.
- Linked-item detection conservatively leaves links in code in the attachment
  row, including unclosed fences. Chips and following punctuation stay together
  in both Markdown and plain text. Plain text preserves typed newlines and a
  standalone list-marker sign as literal content.
- Assistant text receives the parent's current part without subscribing to
  unrelated stream deltas. Provider icons, waiting dots and subagent inference
  selectors isolate their own updates from the transcript body.
- Tool content-block validation stops at the first non-text entry. Accumulating
  a schema error for every entry can stall on large structured numeric arrays.
- A one-line command output reserves space for its absolute copy button;
  otherwise classic-scrollbar platforms interpret the button as overflow.
- Working-status marks are flex siblings of their labels so a tall inline mark
  cannot shift the label's baseline. Row and scroll-pill geometry agree during
  their handoff.

## Decisions

### Why a secret card's field is a one-time-code password field

`SecretInput` (every secret card that asks for a value) is `type="password"` with `autocomplete="one-time-code"` while hidden; the eye switches it to `text` until hidden again. Chrome offered "Save password?" once Save made a typed password field disappear, and one tap put the value in Google Password Manager, against the card's promise that it goes only to the command. `autocomplete="off"` does not stop that offer; Chrome, and Safari on iOS, leave one-time-code fields out of what they offer to save. The password-manager extension attributes (`data-1p-ignore` and the rest) reach only those extensions.

Safari leaves the field out only while nothing else in its form can be a username. Any other input there with an `id` or a `name`, even a hidden one with `autocomplete="off"`, is paired with the field, and Safari offers to save the pair. Base UI's `Select` always renders such an input (its hidden input carries an `id`), so `SecretRunCard` puts each field in a `<form>` of its own, keeps the dropdown outside it, and Run sends the card from outside the forms. Alone in its form, every field is the last one to the browser, so Android's keyboard would show Go where it showed Next. A field says `enterKeyHint="next"` while another field is still empty, and Enter (the keyboard's key included) moves to the first empty field, or sends the card once none is left.

The field stays a password field, and is not masked text (`-webkit-text-security`), because a text field loses more than the offer costs. The keyboards on Android and iOS (Gboard, Samsung, the iOS keyboard) turn off personalized learning and suggestions only in password fields, so a text field can let the keyboard learn the secret, and cloud prediction can send it off the device. A password field also blocks copy and keeps screen readers from reading the value. Those would happen silently; Chrome's offer needs a tap. The cost: a password manager that keys on `type="password"` alone may still offer to save, and declining it is the user's choice. Revealed, the field is plain text, so those protections lapse while the value is shown.

### Why highlighting and preview visibility are separate

A tool can show code beside its other arguments, or show only its result.
Keeping the switch independent also means a missing code field cannot bring
back a preview the extension asked to hide.

### Why ANSI input is plain code

The terminal highlighter's ANSI mode drops escape sequences. An input preview
keeps the selected text available for copying, including those characters.

### Why expanded-on-mount content renders synchronously and not deferred

A virtualized row already open at mount must measure its full height immediately.
Deferring that body mounts a short row and then triggers scroll compensation;
only subsequent user expansions defer heavy rendering to keep the click responsive.

### Why scroll follow tracks upward movement and not the bottom gap

Reasoning and tool output can grow between an automatic scroll and its event.
The actual clamped position is recorded first, and only upward movement releases
follow, since a larger gap can come entirely from asynchronous content growth.
Reasoning observes its rendered content because Markdown commits after the text
prop changes; search expansion happens during render so the first commit already
contains the body the highlighter needs.

### Why reasoning previews bound input before stripping Markdown

The header needs only the opening words. Repeated unmatched Markdown delimiters
make stripping a complete long trace expensive, so the preview bounds its input
before applying those patterns. The busy header appears with the first visible
text, even before a complete block is committed. Empty traces take no space.

### Why code views tokenize whole blocks and not individual lines

Whole-block tokenization preserves multiline string and comment context. Large
outputs virtualize their rows; unchanged rows retain their previous colors
while an updated block is tokenized.

### Why tool diffs register themes during render and not in effects

Theme registration is synchronous library state, and the preview requires the
theme name to exist on its first render. Edited themes acquire new names, so
registering them in an effect is too late for both the preview and output dialog.

### Why search result icons come from their sites and not an icon service

Fetching the site's own icon avoids sending the researched domain to a third-party
icon service. A globe represents sites without an icon.

## "I want to change description for Perplexity" (example recipe)

If task is: "change text shown near Read or Skill in compact mode":

1. Check `getToolFilePath` and `getToolSkillEntries` in `staticToolDetails.ts`.
2. Keep `StaticToolRow` and `engine/native/tools/staticToolRow.ts` in sync.
3. Keep all other tool header/output behavior in `ToolPart.tsx` and `toolRow/`.
4. Keep icon changes (if any) in `toolPresentation.tsx`.

Why: only navigation tools use the compact static path; all other tools need observable input and output.

## "I want tool to become expandable" (example)

1. Update `toolRenderUtils.ts`:
   - add/remove a tool name from `STATIC_TOOL_NAMES` only when it has a reliable direct in-app navigation action
2. Ensure `ToolPart.tsx` (`toolRow/`) supports desired header + expanded output format for that tool.
3. Validate the row in a running turn, in an opened group and in a settled turn with its fold opened.

## Safe editing checklist

- Do not duplicate icon logic; keep it in `toolPresentation.tsx`.
- For static tool copy changes, prefer `ProgressiveGroup.tsx` first.
- For expanded output changes, edit `toolRow/ToolExpandedContent.tsx`.
- After edits run:
  - `bun run type-check`
  - `bun run lint`
  - `bun run build`

## Quick map of files in this folder

- Text: `AssistantTextPart.tsx`, `UserTextPart.tsx`
- A user message reads as typed: its Markdown renders with `literalText`
  (`remarkLiteralText` in `markdown/streamdownPlugins.ts`), which turns off HTML
  and character references in the parser, so `<b>` and `&amp;` stay text.
  `prepareUserMarkdownContent` used to escape them to entities in the source
  instead; entities are not decoded inside code spans and formulas, so
  `` `a<b` `` showed `a&lt;b`, and a quote escaped to `&quot;` let two shell
  variables (`$USER ... "$HOME"`) read as one formula. Backslash runs
  before `.` and `?` in prose are doubled there for the same reason
  (CommonMark would strip them as escapes); code, math and every other
  `\` + punctuation pair stay as typed — see "Why backslash doubling stops at `.` and `?`" above.
- Attachment citations: the composer writes `[name.png]` into the text for each
  pasted or picked file. `UserTextPart` gets the message's file names and draws
  each citation of one of them as an inline chip with its file-type icon. The
  Markdown path rewrites it to a `#openchamber-attachment:` link
  (`lib/messages/inlineMessageLinks.ts`) that `markdown/MarkdownLink.tsx`
  renders as a chip; the plain-text path builds the same chip directly.
  Brackets around anything that is not an attachment stay text.
  In a sent message a citation opens what the file's tile above the message
  opens. Both use `lib/messages/attachmentPreview.ts` to resolve the target
  and `message/useOpenAttachment.ts` to open it per runtime. An image
  opens the viewer, text sent inline (a pasted text, a picked text file) the
  text dialog, a PDF sent inline the document dialog (the Files view's PDF
  preview, `ToolOutputDialog`; not in VS Code, whose webview policy blocks
  both its frame and pdf.js), a file attached by path (`file://`) the file
  itself, in the editor in VS Code and a Files tab elsewhere. A citation whose
  file opens nothing (another binary sent inline, a folder) stays a label. Only `UserTextPart`
  makes chips clickable: `withAttachmentChips` draws labels unless the caller
  passes `isOpenable`, so the composer, the queue and context blocks get no
  dead tab stops. A click that ends a text selection over a chip leaves it
  closed.
  A known skill (`$name`, `/name` in messages sent before skills moved to
  `$`, or the yen and full-width spellings a CJK IME types for the same key)
  renders as the same chip with the book icon and still opens the skill file
  on click. The composer draws the same chips
  (`composer/editor/composerLanguage.ts`).
- User-attached context (inline code comments, terminal selections, browser
  annotations, PR comments/checks): `UserContextPart.tsx`. `UserTextPart`
  routes to it when the part's metadata carries an `openchamberContext`
  payload (see `lib/messages/contextParts.ts`, which owns both the send-time
  builder and the read-back parser). Linked source-control issues/change
  requests and tracker items are instead converted to link file-parts in
  `normalizeUserDisplayParts.ts`; a tracker item's part names its tracker in
  its type (`application/vnd.openchamber.tracker-item-link; provider=linear`)
  so the chip wears the tracker's mark, and Linear's older type still reads as
  Linear's. An item whose link the text holds draws as an inline chip there
  instead (`referenceLinkChips.tsx`); `normalizeUserDisplayParts` keeps the
  payload behind each display part (`linkedItemOfDisplayPart`) for it. Clicking
  either chip opens the item in the Tracker (`useOpenAttachment`). A `linear-issue` context payload from before trackers parses as a
  `tracker-item` of Linear (`lib/messages/contextParts.ts`). Legacy pre-metadata messages still render
  via text sniffing (`<terminal_context>` blocks, `GitHub issue context (JSON)`
  and `Linear issue context (JSON)` prefixes). A `code-comment` or `file-quote`
  card carries an open button beside its caption that opens the file or diff
  the comment was written on (`components/comments/useOpenCommentSource.ts`),
  so a sent comment leads back to its line. It is a separate action so the
  quote keeps expanding on click, and a whole-file comment with no quote still
  has it.
- Tools: `ToolPart.tsx`, `toolRow/`, `ToolPartDiffPreview.tsx`, `PlainDiffFallback.tsx`, `ProgressiveGroup.tsx`, `toolPresentation.tsx`, `toolRenderUtils.ts`, `GuestToolTable.tsx`, `GuestToolCard.tsx`
- MCP Apps: `McpAppViews.tsx` draws the views an MCP server attached to a call (or to the calls of a Code Mode script) under the call's row, in both renderers, while OpenCode reports `mcp_apps` on for the session's folder. A call with a view stands alone instead of joining an activity group, and its row stays out of a settled turn's fold like a shown page, so the view is on screen whatever the fold does. The protocol, sandbox and CSP are `lib/mcpApps` (its `DOCUMENTATION.md`).
- Reasoning: `ReasoningPart.tsx`
- Status/placeholders: `WorkingPlaceholder.tsx`, `SessionActiveSpinner.tsx`, `MigratingPart.tsx`; the dots after a busy label are `components/ui/busy-dots.tsx`
- Utility renderers: `VirtualizedCodeBlock.tsx`, `MinDurationShineText.tsx`
