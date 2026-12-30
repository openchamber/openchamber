# Overview

## Ownership

The overview page: one read of what waits on the user, what runs, what looks
done, and which worktrees can go, across every registered project. It opens
from the sidebar's Pages section and the command palette on desktop and web,
and from the sessions drawer's More menu on the phone
(`OverviewPage layout="mobile"`). VS Code has none: without a server there are
no done hints, recaps or worktrees.

Why the page exists, every decision behind its rules and its look, and what is
left to build are in `ADR.md` beside this file.

- `lib/overview/overviewModel.ts` decides where a session or worktree goes.
  It is pure and owns every rule below; tests sit beside it.
- `useOverviewData.ts` gathers the facts from stores the app already keeps
  live and follows what the page needs while it is open. It also holds the
  waiting row's text and the open answer area (they live here because a
  component file may export only components).
- `OverviewAnswer.tsx` draws the Answer button and the area that answers a
  question form under its row.
- `OverviewQuestionText.tsx` draws the text around the question in that area.
  `hooks/useOverviewQuestionText.ts` reads it, and
  `lib/overview/questionText.ts` picks what belongs to the question's turn.
- `overviewReasons.ts` names why a row is listed and picks the guessed waits
  that Mark done covers.
- `useWorktreeChangeRequests.ts` reads each worktree branch's change request.
- `overviewActions.ts` runs Done and Clean up.
- `OverviewView.tsx` draws the page.

The page reads; it never owns state. In work is `lib/sessionWorkMetadata.ts`,
unread is `sync/session-unread.ts`, branch PRs live in the shared
`useGitHubPrStatusStore` (the page asks for its worktree branches under the
sidebar's keys), linked items are `useTrackedItemsStore`, read through the
sidebar's one repository-thread path (`getLinkedSidebarChanges`,
`getLinkedSidebarIssues` with `useRepositoryUrlMatcher()`).

## Invariants

- The page exists only while the server reports `overviewFeatureAvailable`
  (`OPENCHAMBER_OVERVIEW_ENABLED`, `packages/web/server/lib/overview/feature-flag.js`).
  Without it there is no entry anywhere and `setOverviewOpen` does not open it.

- Session rows are top-level. A subagent's running and its requests roll up
  to the session the user opens; `/btw` side questions have no row.
- A waiting row says what is asked, a subagent's request included: the first
  permission, else the first form, else the first page. A form shows its first
  question's description, else its title, else the form's title, led by the
  number of questions when there are several. A permission shows the chat's
  summary with its target and, on a safety-net hold, the chat's note. A page
  shows its title.
- Nothing on a resting row sends. "Answer" shows only for a form the blocking
  index kept `fields` for and that is not the web-search consent form
  (`metadata.kind`); everything else keeps "Open", permissions included: the
  index holds too little of a permission to approve it safely (no diff, working
  folder or full command).
- The answer area shows every question with the chat's own field control and
  one Submit, off until every field has an answer (a boolean starts answered),
  while the connection is lost, or while the machine holding the session is
  unreachable. There is no Cancel: cancelling tells the agent so, and "Open"
  offers it. Enter in a text box submits as the chat's card does; on the phone
  layout only with Ctrl or Cmd. A half-typed answer is the chat's draft for that
  form (same scope as the chat's dock), so it survives closing and "Open"
  shows it. The chat stays mounted under the page, so the dock, the in-chat card
  and the area follow that draft through `subscribeFormDraft`
  (`components/chat/formDrafts.ts`). It fires only when the answers change, so
  each surface keeps its own step and two surfaces cannot echo each other.
- The area belongs to one request (its own session id and form id) and shows
  the form as it was opened. When that form leaves the index by any road but
  the area's own reply, the area stays where it is with its fields and Submit
  off, says it was already answered or is no longer there, and offers "Close";
  "Answer" and Escape close it too. It works again, with what was typed, when the
  form returns unchanged under the same id, as after an OpenCode restart. A form
  replaced under that id with another title, wording, options, defaults or limits
  is another question (`formSignatureOf`), also when no settle was seen between
  them: the area goes off, its draft does not carry over, and the new form needs
  its own "Answer". So is a form under that id that names another message or call
  (`metadata.tool`); with the same fields, what was typed is still there. A reply refused for the same reason ends
  in that same message. After a successful reply the area closes, and for
  500 ms every click on the page does nothing, "Mark done", "Remove" and the
  counts included: the rows move up, so a second tap on Submit's place would
  land on one of them. Closing by "Close", "Answer" or Escape starts no such
  pause. Any other failure keeps the area and what was typed, with the chat's
  text. The
  session's next form needs its own "Answer".
- "Show text" sits above the questions when the form names the message that
  asked (`metadata.tool`). Nothing is read before the tap: not on opening the
  page, and not on "Answer". One tap makes two reads of the asking session (a
  subagent's own), one after the other: the 20 messages before the card's, then
  21 from the card's own on (a page starts after its anchor, so the second is
  anchored on the message before the card; a card that opens the chat is read
  from the start). "Earlier" and "Later" read one more page of 20 each. No read
  walks on by itself, so their number does not grow with the chat or the
  distance. 20 covers the 14 messages that lie between a question and the last
  text of its turn at the 90th percentile on one busy server.
- A tap is not small. On 397 cards of one busy server, the card's message with
  20 before and 20 after was 260 KB in the middle and 790 KB at the 90th
  percentile as stored, and 140 KB and 257 KB with each tool part cut to 1,500
  characters. The reads ask for tool shells, which keep whole edits and subagent
  results, so what travels lies between the two, before compression.
- It shows the card's turn in the order written: the agent's texts, the user's
  messages among them (muted), and "Question asked here" where the call stands.
  Tool calls and reasoning are left out. A turn ends at an `idle` marker only: a
  message the user writes while the agent works belongs to the turn. A chat
  without markers is one turn, as far as the pages read. Other turns show after
  "Earlier" or "Later", with "Another turn" where one begins. "Later" stays,
  since a running turn still writes. It pages on from the last finished
  message, and reads the card's own message beside that page while it is
  unfinished: a second read on that tap.
- While the asking session has a staged revert, what the chat hides is hidden
  here too; with the card's message among it, the view says the message is gone.
  A marker set, moved, taken back or committed while the text is open drops
  what was read, so text a commit deleted does not come back.
- On the first read the mark is brought into view. The page scrolls only as far
  as the text pushed the questions down, so they stay where they were unless
  that would take the mark off screen; while the user types in them, or has
  scrolled past the button, they do not move. Otherwise a wheel, touch or key
  between the tap and the text leaves the page where it is. Desktop gives the
  text its own 35vh scroll box; the phone has none.
- A read belongs to the server, the session, the form, the message and the
  folder the blocking index holds for that session while the form waits (the
  last one once it is gone), and to the session's revert marker. A change of any of them, "Hide text" or closing
  the area aborts it and drops its answer. A question answered elsewhere keeps
  the text, also one still being read: it is the same message.
- A failed read says so and offers "Try again"; it never reads as a turn with
  no text, and answering stays possible. A message that no longer exists says
  that. With the connection lost, or the machine unreachable, nothing is read.
- The text is Markdown as the question is. File links and local images start in
  the asking session's folder; with that folder unknown the text is plain. The
  reads never go to the open project's folder. A selection that touches the text is not added to a composer: the
  chat behind the page is another session's.
- While an area is open, only order and height are held: a row keeps its place
  and whether it has a second line, and everything else is live. A second line
  with nothing left to say keeps its old text, invisible also to screen readers,
  so its height stays. A row that now has a question but had no second line
  gets its text when the area closes. A row that left the list stays as drawn,
  its actions invisible (not removed, so nothing resizes). Once another section
  draws a row for its session (Running, Looks done, or an open In work group),
  or the session is marked done, it keeps only its place, empty; behind a closed
  group it stays as drawn. New
  rows go last. The session that holds the area keeps a
  live row also once nothing of it waits, and that row draws the area's form.
  The held rows are React state, so an abandoned render leaves nothing behind,
  and a page that is not ready holds nothing.
- On the phone the title has the first line to itself; label, project and time
  go below it, and the second line may take two lines. A second line that grows
  from one line to two while an area is open moves the rows below it by a line.
  On the line under the title the time is never cut. Project and machine names
  give way with an ellipsis first, then what the session does is cut. On a
  clean-up row the project name does not give way: it is whole up to 5rem, and
  the reason is cut first.
- The count at the top is the rows listed under Needs you, rows held for an open
  area included; a row left empty is not counted. The row holding the area is
  never left empty, so a session that starts running after its form was answered
  elsewhere is in Needs you and in Running until the area closes.
- A section header keeps one height with or without its button, so "Mark all
  done" coming or going does not move an open area. A touch-sized button reaches
  past the header.
- While the page shows, the chat's permission shortcuts do nothing. The page
  marks its root with `data-overview-page`, because the phone and iPad shell
  shows it without setting `isOverviewOpen`.
- Opening focuses the area, closing returns focus to "Answer". Escape inside the
  page closes the area and stops there, so the phone surface does not close.
- On the phone the 36px touch size comes from the global rule in
  `styles/mobile.css`; the area adds no sizes of its own. It has no scroll box
  there either, so the page is the only thing that scrolls and the browser can
  bring the focused text box into view above the keyboard. Desktop keeps the
  height limit.
- Needs you also lists account pages still expecting the recipient's answer,
  using the same received-pages feed as the Shared pages badge. Each row
  names the sender and the time since receipt and opens the page. Pages can
  appear before the session list finishes loading.
- The empty state waits for the session list to load, so an unfinished read
  cannot claim there is nothing to show.
- Subagent ancestry traversal uses the status index's 8-level bound.
- A permission or question shows from any session. The rest follows
  `isOverviewFollowed`: with In work on, the sessions in work; with it off,
  the sessions touched in the last two weeks, so years of sessions nobody
  reopened do not all wait on the user. A session outside that shows only
  while running or, for a scheduled run, when its last turn failed.
- A blocked PR (orange) reads as failed checks when its checks failed and the
  branch does not conflict, and as a conflict otherwise, which covers a PR
  GitHub reports it cannot merge.
- An unread session waits on the user even when it looks done: it reaches
  Looks done once it is read.
- A followed session whose last reply seems to wait for the user
  (`isWaitingOnYou`) stays in Needs you, read or not. A failed turn or a blocked
  PR keeps its own label. Its row shows the recap and Open, and offers Mark done
  while In work is on and the session is in work; with In work off nothing
  dismisses a wrong guess but the next message. On the phone Mark done takes the
  place of Open, since both leave the label no room and a tap on the row opens
  the session. While the session holds the open answer area its row stays the
  question's, and neither Mark done nor Mark all done covers it until the area
  is closed. Marked done while another row's area is open, it keeps only its
  place, empty.
- Done signals rank: a merged PR (branch or linked) while no PR of the session
  is open or of unknown state, then every linked issue closed (none open or
  unknown: "issue closed" when any was completed, "issue dropped" when every
  one was not planned or canceled), then Jev's current `suggestDoneAt`. A
  closed unmerged PR counts neither way. A failed last turn, a current
  assist reply that continues unfinished work (one that answers a question or an
  offer does not count), or uncommitted files in the session's own worktree veto
  any of them; the row stays under In work and shows the veto. No Jev call is
  made for the page.
- Stalled is in work, idle, not done, and untouched for 3 days
  (`OVERVIEW_STALLED_AFTER_MS`).
- The page reads every project's worktree list itself (`listProjectWorktrees`)
  on open and on window return: the sidebar's map holds only the projects its
  Tree view expands. It also reads each worktree branch's change request itself
  (`useWorktreeChangeRequests`): the directory's repository binding names the
  account, and the shared status store asks the host once per branch under the
  same key the sidebar uses. Without that read the page knew PR state only for
  the branches the sidebar showed, and Clean up stayed empty in List view. A
  branch whose repository has no connected account, or whose read failed, is
  unknown and never offered.
- A fresh project worktree list takes precedence over the sidebar's map. A
  failed read or a non-repository project keeps the sidebar's known entries.
  Fresh entries can lack status; an explicit status other than ready excludes
  an entry because it is still being set up or is gone.
- A failed git read leaves a worktree unknown and excludes it from Clean up.
- A merged change request's head commit anchors the loss check: commits after
  that head still count as work to lose.
- A space's sessions belong to the project the space is created from once the
  space list identifies it. A session on another machine belongs to the
  project its checkout there is linked to (`hubProjectDirectory` of the
  machine's project), and its row names the machine at its end.
- A session moved to another machine (`openchamber.movedTo`) has no row: it is
  a read-only pointer here, and its copy on the machine carries the work.
- Clean up offers only linked worktrees of registered projects, never the
  primary checkout, never one in use (a
  running session, the open session, the directory on screen), never one
  holding a session in work (that session's row offers it), and nothing git
  has not answered for. Merged, or no open PR and nothing for 14 days.
- A Looks done row offers Clean up only when it is the last session in work
  in that worktree; otherwise Clean up would close another session's work.
- Clean up decides at the moment of the action, never from the rendered row:
  it stops when the worktree or a session there is on screen, a background
  command runs there, or the host's status map (`getActiveSessionStatuses`)
  reports a session there running; a failed status read stops it too. It reads
  git and stops if git reports more to lose than the user agreed to: nothing
  for a clean worktree, the confirmed losses otherwise. It checks what runs
  again after the git read because an agent can start during that round trip,
  then takes the sessions there from the store,
  marks the ones in work done, archives all of them, and removes the worktree
  with its local branch. A failed archive stops before removal.
- A failed removal leaves sessions archived, where they remain recoverable.
  Teardown is skipped only through the failure toast's "Delete without teardown"
  action.
- Marking sessions done isolates failures per session so the remaining sessions
  still proceed; failed sessions are returned to the caller.
- Bulk actions: Mark all done covers Looks done, including rows that rest on
  Jev alone, since Done comes back with the next message, and the sessions in
  work that only seem to wait for the user. The button sits in Looks
  done, and in Needs you while Looks done is empty. Clean up all covers only
  worktrees where nothing is lost. Each confirmation lists what it touches
  and, folded, what it leaves out and why.
- Bulk Clean up marks every selected row pending before the removal loop starts,
  including rows waiting for their turn, so a second click cannot race the loop.
- While open, the page follows the linked items and branch PRs of the sessions
  it judges (`useTrackedItems`) and reads git for the linked worktrees: once on
  open, when the set changes, when the window returns, and after an action.
  Closed, it costs nothing.

## Decisions

### Why bulk Done here and not in the sidebar

The sidebar's In work block has no "close all": nothing leaves it without the
user's own click. The overview shows each row's reason and the confirmation
lists every session, so a bulk Done here is still the user's decision, made
with the evidence on screen.

### Why Jev-only rows are in bulk Done but not in bulk Clean up

Done removes nothing and reopens on the next message; on the held-out set
Jev's hint was followed by more edits after 22 of 80 hints, which costs a
reopen. Clean up deletes a worktree and its branch, so it rests on host and git
facts only.

### Why Mark done and Clean up are two buttons

"Done" means leaving In work. Removing a worktree is a different act, so it
has its own name and a tooltip that lists what goes, and appears only where
nothing is lost.

### Why review requests are one folded line and not rows

A repository whose CODEOWNERS names the maintainer requests their review on
every pull request, so `review-requested:@me` returns the whole open queue (30
rows on the maintainer's own screen). That is the board's catalogue, not
something waiting on the user. "Waiting on you" shows one line with the count,
read from one page of the search ("30+" past it), which opens into the list.

### Why one column of rows that each carry their action

The page speaks the sidebar's language: the same marks for a request, an
unread end and a running turn, bold titles where something waits, the time at
the row's end. Sections are told apart by space and a hairline, not fills. The
project is named only when the page spans more than one.

Every row carries its own actions at rest (quiet, full on hover), since the
page exists to act without opening each session; hidden-until-hover actions
were never found. The reason a row is listed sits beside its title in the
colour of its state, so the state is readable without the 12px mark. A second
line under the title carries only what helps decide: a recap on a done row,
the question asked on a waiting one.

Opening a row uses its own button over the text so adjacent action buttons
remain separate buttons. An unread end uses the sidebar's unread component;
its mark conveys the waiting reason without a repeated text label.

The top is one line of counts, each a jump to its section, in place of a
sentence: the same facts, scannable, and nothing counted is hidden below.

What runs is a section of rows with the activity mark and the turn timer: the
running sessions are what the user comes back to check, and the chips under the
summary were glanced past.

In work is grouped by project, one row per project with its counts, the
sessions underneath when opened (a single project lists them straight away).
Twelve flat titles read as the sidebar again. Stalled sessions sit last in
their project with a note instead of a section of their own. Clean up is open
by default with the bulk action in its header; a folded section at the bottom
was never opened.

Rejected on the maintainer's screen: a 640px column (thin, every section one
grey list), a main column with a rail and tinted section tiles (fills too loud,
the rail truncated every stalled title), then a 58rem column with a summary
sentence, hover-only actions, a flat In work list and folded Stalled and Clean
up sections (too simple per row, too much as a whole).

### Why review requests come from one provider

They come from one search across the registered projects
(`useRepositoryAcrossReferenceList`), which asks a single provider: the first
in registry order whose descriptor has `features.referencesAcross`. Only
GitHub has it today, so projects on GitLab, Gitea or Gerrit are left out until their
provider offers that search.
