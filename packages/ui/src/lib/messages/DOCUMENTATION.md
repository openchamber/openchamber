# Message helpers

## Ownership

This module owns attached-context encoding and read-back, message-derived model choices, error classification, reply selection, attachment targets, and shared chip representations. Composer stores own editable drafts and picker selections; chat components own rendering, and runtime APIs own delivery and file access.

## Invariants

- Received pages carry an optional `[Page xxxxxxxx]` label in both prompt and context. Only a matching context part turns that label into a page chip. Older messages lack placement information and show the chip where their context appeared. The label survives queue concatenation, file expansion and edits without including the original share link.

- Attached context travels as separate synthetic messages with model-facing text and structured metadata. Construction and read-back stay together so the timeline can recover the same context after persistence; message Markdown formatting handles these messages separately from ordinary message parts.
- Context read-back validates server and optimistic metadata before use. Synthetic messages can omit `type`; typed carriers are accepted only for text. The `opencodeComment` mirror survives queued-message round trips.
- Missing source-control providers in older repository issues, change requests, and review context mean GitHub. Legacy GitHub issue/PR and Linear issue payloads and MIME types remain readable. The shared change-request MIME spelling names GitHub but represents every provider.
- A matching neutral link MIME without a provider yields an empty provider string; an unrelated MIME yields null. Callers preserve that distinction when deciding whether an attachment is a reference.
- Code-comment `code` remains the original quote. `changedCode` holds the text at those lines when sent after a change, including an empty string when nothing remains. A diff origin can be absent for uncommitted changes and older messages.
- Whole-file comments use zero for both line numbers, quote no selection, and omit the mirrored selection because the model reads the file itself.
- Guest context data stays opaque for its return trip to the guest and is never rendered. Shared-page model text contains the page as another person's content and excludes the share link, key, and PIN.
- Session references retain a message ID for linked messages with no text so their chips remain discoverable. A session-message excerpt is display text; the attached message is sent whole.
- `lead-return` is the one context kind no picker attaches: `sendMessage` adds it in front of a prompt to a lead when at least one turn since the user's previous own message was started by something else and the user's message is more than 30 minutes old (`lib/leadReturn.ts`, `sync/lead-return.ts`). It counts turns by their boundary, not inputs: a run of consecutive machine inputs (a synthetic message whose `metadata.source` is `openchamber-session`, `openchamber-wait`, `openchamber-workflow`, `shell` or `subagent`) is one turn when an assistant reply follows it before the next user message or the end, whatever the statuses in the run, and nothing when no reply follows. A session result or workflow report the run picked up while working opens no turn in the chat (`createReportFolds`, `components/chat/lib/runningStep.ts`), so it starts no run here either. A child's silent `waiting` note joins the run of whatever woke the lead next, and a `waiting` notice that woke the lead (an approval or escalation) counts by its reply. A reply sent from the digest counts as the user's own message. Its text tells the lead how long the user was away, how many turns ran without them, that those turns are folded in the chat and unread, and how many digest questions wait. When the loaded messages do not reach the user's previous message, the count and the duration cover what is loaded and the text says "at least". Only the model sees this note. Transcript renderers and previews omit it, and it never returns to the composer as a draft.
- Linked context uses text fetched or built when attached, supplied by its picker. Reverting or forking restores draft-backed context; linked items stay with their own pickers and have no inline draft form.
- Queued-message previews are display summaries. Editable and delivered text retain the full content; model-context limits preserve content from both ends.
- Reference and session chips share their representation between composer and sent messages. Session chip derivation stays free of I/O so Markdown rendering can use it.
- Attachment citation lookup uses the same case-insensitive basename matching as citation detection, so a rendered citation resolves the attachment it names.
- Recognized errors come only from assistant messages. Decoding accepts live `name`, stored `type`, and older `data.message` shapes; unrecognized payload fields do not become guessed errors.
- Latest-reply selection uses a completed textual answer ending with `stop` in the latest prompt. Streaming messages, tool-call steps, and aborted turns do not count as an answer to read.
- Turn model choices come from assistant replies because OpenCode user messages carry no model. Replies with unloaded or empty parts cannot establish the latest choice. Session-record model choices leave agent selection separate, and field-equal choices retain their previous reference.

## Decisions

### Why stable context wording and not text regenerated from transport metadata

Adding structured metadata preserves the existing model-facing wording so a transport change does not change model behavior. Linked items require their picker's fetched context because their metadata alone cannot recreate it.

### Why a returning user's note rides the prompt and not the lead's instructions

A lead that worked alone for hours answers a returning user as if they had read its last turns, which the chat folds to one line each. Only the client knows at send time how long the user was away and what they could have seen, so the note is attached to that one prompt; a standing line in the lead's instructions would apply to every message, including the ones sent mid-conversation.

### Why selections say the user wrote to the agent and not "Comment on <file>"

Code comments and quotes reach the model as synthetic parts, often with no typed text beside them. A bare "Comment on `file` lines 3-16 in the changes of branch …" header read like a review comment from someone else, and models drafted a reply to paste into the pull request. The text names the user as the author and the agent as the addressee: "The user selected …" for the quoted code, "The user wrote this to you about …" before the user's words. A chat quote without a `sideChat` role came from a selection in this conversation; a forwarded side-chat question or answer keeps its role so the model reads who said it and where it came from.

### Why an early metadata-key check and not unconditional schema parsing

Most message parts carry neither context key, and both schemas reject undefined. Checking the keys first avoids allocating a ZodError for ordinary parts.

### Why exact interruption details and not an aborted substring

The structured interruption name and whole details `aborted` or `Step interrupted` identify a user stop. A connection or provider stream can also be aborted, so substring matching hides the actual failure and mislabels it as a deliberate stop.

### Why manual model overrides survive conflicting history

A real send updates the selection store to the sent choice. A later conflict with history therefore preserves the user's picker change after the last prompt.

### Why shared claims and not automatic reading in every window

The main window, mini chat, and browser tabs can display the same reply and share origin storage. A Web Lock makes the claim check-and-set atomic so only the claiming window reads; without Web Locks, storage records the claim but cannot guarantee exclusivity.

### Why chip margins and label clipping stay separate

Negative vertical margins keep a chip from increasing the text line's height. Clipping belongs on a normal-line-height label because clipping the chip or a one-em label cuts glyphs; trailing punctuation stays attached through a nowrap wrapper or Markdown's U+2060 word joiner so it cannot wrap onto the next line alone.

### Why by-path attachments open in the file viewer

Most by-path attachments open from disk through the file viewer. Videos open
in chat from the same raw file route. A saved video can arrive as a plain
text path note. Its recognized opening and absolute video path distinguish
it from ordinary attached text that happens to contain a link.

### Why plain citations track code by occurrence

Plain text can show a chip inside typed code. Only a prose occurrence can
replace a tile. A fence closes with the same marker and at least its opening
length, so a tilde line inside backtick code leaves the code range intact.

### Why inline PDFs stay labels in VS Code

The app's webview policy excludes the PDF viewer frame and the blob URL read by pdf.js, so an inline PDF has no preview target there.

### Why quote display text differs from the model's quote

The model receives the original Markdown selection, while previews remove Markdown markers for readability. Single `*` and `_` characters remain in display text because they can belong to literal expressions and names.
