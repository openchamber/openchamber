# Chat message preparation

## Ownership

This module owns the display records and prompt previews shared by the chat
timeline and its navigators, running-work context, streaming text boundaries,
and the visual kit shared by generated pages and UI blocks. Turn projection
belongs to [turns](turns/DOCUMENTATION.md); viewport behavior belongs to
[scroll](scroll/DOCUMENTATION.md). Transport and authoritative message state
remain with the OpenCode integration and sync modules.

## Invariants

- Composer context belongs only to the prompt sent with it. A contiguous
  synthetic run before that prompt supplies its attachments; context just after
  the optimistic prompt also belongs to it when its ID precedes the prompt's.
  Client and server clocks can order echoes differently, so minted IDs preserve
  attachment ownership and order while echoes arrive individually.
- Synthetic messages without user context stay hidden unless they represent a
  background report or a session notice. Notices remain available to turn
  splitting even when their role normally renders nothing. Composer-visible
  agent and model changes need no duplicate transcript row.
- A notice arriving during a step stays with that step after completion,
  including when another prompt is queued behind it. An outcome without an end
  time counts as finished, so old history cannot take later prompts' notices.
  Notices awaiting the first step stay in the prompt's turn until it arrives;
  notices after an answer remain between turns unless they open the next step's
  turn.
- Background reports and compactions open turns so the agent's reaction appears
  below them. The last skipped notice between an answer ending with `stop` and
  the next assistant message separates their turns; notices between `tool-calls`
  steps leave the run together. The splitter consumes every message in order.
- Prompt previews use the same folded context as user bubbles, so an
  attachment-only prompt has a label. A lone empty text part supplies no visible
  prompt. Change requests without a provider retain the GitHub pull-request
  caption, and React preview callers include the provider descriptor in memo
  inputs so a newly loaded provider registry updates the wording. Rail previews
  read context captions without depending on link-chip labels.
- Unchanged normalized messages, folded user and assistant entries, and preview
  parts retain object identity. Turn reuse and rail memoization depend on these
  references, so normalizing into a fresh array on every publish invalidates
  otherwise unchanged rows.
- Running-action notes accompany user sends and record delivery for the session
  that takes the message. They announce running browser actions and later stops
  without starting another turn, so the agent can reuse an existing stack.
  Delivery memory is local to the app lifetime; reloading can repeat a note,
  and a run that starts and stops between sends needs no note.
- Background subagent activity comes from busy child-session status because a
  background command has no parent transcript entry until its report arrives.
  Tool-call rows, delivered reports and workflow cards own their corresponding
  children, so the running-run list excludes them to avoid duplicate rows.
- Generated pages and UI blocks share visual-kit variables and CSS so their
  charts and badges agree. Pages supply the app's rem through `--oc-rem` and
  receive tile tones without requiring the app stylesheet; dark tile mixes
  stay smaller because the same mix is stronger near black.

- Question entries (`questionEntries.ts`) are read from the call itself: the
  options from its input and the answers from the picks the tool recorded
  (`metadata.answers`, one array per question, read by `recordedAnswers` in
  `message/parts/toolRow/questionOutput.ts`, which the stock row uses too).
  The tool writes a typed quote into its reply text unescaped, so the text
  alone cuts such an answer short. A call without recorded picks, and a blank
  pick, fall back to the reply
  (`User has answered your questions: "Q1"="A1", ... You can now`), with
  backslash-escaped quotes on both sides. Reply answers are matched by position
  first, because the tool writes them in the order it asked; matching by text
  first handed the first answer to every entry of a call that asked the same
  text twice. A call without readable input still lists the pairs its reply
  names.
- The tool appends ` (Recommended)` to the option it recommends in the
  recorded reply, never to the label. Option matching ignores it, and every
  place that shows an answer strips it from every pick of a multi-select
  reply, which joins its labels with `, `. A single-select answer marks an
  option only when it is that label exactly; a multi-select reply is parsed as
  whole labels, longest first because a label may hold a comma, and a reply
  with free text beside the picks marks only the labels it names as whole
  segments. The free text is kept beside the marked options
  (`answerChoices`): the form takes an option and an Other answer in one
  multi-select question. Recorded picks need no parsing: each one is a label
  or typed text.
- Answered questions belong to the turn whose opening is the latest at or
  before their message (`buildQuestionEntriesByTurnId`, over
  `buildTurnWindowModel`): v2 assistant messages carry no parent id, and a
  question asked after a mid-run compaction belongs to the turn the compaction
  opened. A turn is in the prompt selector when its prompt has readable text or
  it asked a question (`isPromptSelectorTurn`), and the selector's current
  marker reads the same rule. Entries are cached by the parts they came from,
  so a rebuild over unchanged messages returns the same arrays and the rail's
  memo holds while a reply streams.
- A card shows the question's last sentence ending in `?`
  (`questionSentence`): models often lead with background.
- A waiting question is suppressed from its call when the column's forms are in
  the chat (`questionPartSuppressed`): the timeline's cuts, the size estimate
  and every body that draws the part itself skip it, so it is no card row and
  no empty row at the call. The form at the transcript's end takes the answer.
- A question's own state is read per question (`unansweredQuestionState`), not
  from the call: a call that got an answer for one of its questions and left
  another blank reads the blank one as `Not answered`, never the call's reply
  text and never `Stopped before an answer`. The call's state still decides
  whether the card sticks.
- A question row's open state is the reader's decision per part id
  (`questionExpandedState.ts`), shared by every renderer and kept across
  session switches until a reload or the 4000-entry trim. Without a decision
  it follows `autoExpandAnsweredQuestions`. The expanded tool rows a message
  opens with are cached by message id beside it, minus its question rows.

## Decisions

### Why pending background records wait for the user's answer

While a page or secret card waits, background records stay out of the displayed
timeline until the wait ends. Showing them as a new turn removes the waiting
question from the active chat even though the agent reads them only after the
answer; an unchanged result retains the original array identity.

### Why streaming reveals completed blocks and not individual tokens

Completed blocks keep text stable while token-by-token updates rewrap words and
move the last line. A heading or bold-only title waits for its following block
so it never appears alone; the start of a new block can finish its predecessor
before that new line is complete.

### Why long streaming tails have a boundary fallback

A long fence or unbroken paragraph must still show progress. Once the held tail
exceeds the threshold, complete lines and then sentence or word boundaries
release text while the incomplete word stays held.

### Why chart series use a separate palette from syntax colors

Syntax colors can place near-identical hues beside the theme accent and make
adjacent chart series indistinguishable. The shared chart palette keeps series
separate, starts with the app accent and uses darker hues on light backgrounds.
