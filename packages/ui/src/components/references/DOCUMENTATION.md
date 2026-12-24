# Reference picker

The picker for a project's issues, change requests and discussions (where the
host keeps them), on whichever
source-control provider hosts it, and each served tracker's work items
(Linear issues), used by the
composer (any number of items, attached together) and by New Worktree (one
item, which names the branch). The issues and PRs board
(`components/sourceBoard`) lists the same items on a full page and acts on
them; see *Board* below. Extensions are not inside it: they draw their
own search in an iframe and attach through `host.attach`, so the + menu lists
every source, the repository's provider, each tracker and each extension, as its own row.

## Invariants

- A close, reopen or merge through the app ends the item's label hold immediately, so the changed state can remove it from the list. A label hold restores a dropped item only in a label-filtered list; a drop from an unfiltered list is authoritative.
- Repository cache keys include the binding revision and resolved read context. An in-flight answer for an earlier binding fills only its earlier key.
- A forced value read starts a new request at once instead of waiting for one already running; the older request's answer is dropped because it is no longer the key's running request, so it cannot replace the follow-up. The same holds after `forget` or `clear`, and a settled key keeps no record of its requests.
- A batch read supplies an outcome for every requested key. An omitted key becomes an error, so it cannot remain pending indefinitely.
- The label panel reads once per opening even when the binding changes its reader's identity. Treating each new reader as another opening can loop reads.
- Comment edits preserve leading whitespace because Markdown uses it for indented code blocks.
- A thread write stays guarded until the preview reads the thread again. The pre-write thread still shown would otherwise let a second click act on stale state.
- An absent stack means the relation chain is unreadable or unknown; it does not assert that the item belongs to no stack.
- List-backed change-request size is available only with changed-file diffs, and pipeline totals only with CI jobs. A detail read without those inputs leaves the totals unknown.
- A followed tracker state can retain its existing id when its name changes. A transition to another state does not supply that state's id here.
- Unsaved comment drafts include the writing account's provider, instance and account id in their scope, with an empty account marker while unknown. Switching that scope closes the current editor. Comment and item draft stores each retain at most 20 drafts, dropping the oldest.
- A tracker reply draft includes the runtime, tracker, item identifier and writing account, so it follows that account across mount and disconnect and never appears for another account. A refused or disconnected post keeps it; a posted comment drops it. The reply draft store retains at most 20 drafts.
- Closing or unmounting the image viewer restores application shortcuts, including when its preview disappears while the viewer is open.
- A picture in a preview's Markdown that is not inside a link opens the chat's picture viewer on a click, Enter or Space (`useReferenceImagePreview`; `usePreviewableImageTargets` gives each such picture a focus stop once it has loaded). A picture inside a link keeps opening its link. The gallery is the preview's loaded pictures at the moment it opens, and on the phone a sideways swipe at fit steps through them.
- While the viewer is open it is the only owner of Escape and Back: on a zoomed picture the first press returns to fit, the next closes the viewer, and neither reaches the picker. The picker's own keys (Up and Down in its search) never pan the picture. On mobile the viewer sits above the picker's sheet, and the picker keeps its selection, search and scroll when the viewer closes.
- A picture served by the app's own server (`/api/` on the same origin, or any address with `oc_url_token`) opens through a loader (`pictureSourceOf` in `chat/message/imagePreviewSource.ts`): the token is dropped from the address, the bytes are read with `runtimeFetch`, and only those bytes reach the viewer. A PR upload, an outside-project file or a relay-served picture therefore never hands its key to the system's long-press menu, Download or Share. Pictures from outside sites keep their public address.
- A replacement scroll element owns a separate saved offset. Crossing the phone layout threshold or retrying a boundary must not restore an earlier element's offset into it.

## Decisions

### Why the picker remounts on open and not resets in effects

Each opening starts with the remembered tab and an empty search. Remounting establishes both before the first paint; effect-based resets would first show the previous opening's state.

### Why host text uses the composer editor without prompt tokens

Host text is Markdown source, where mentions name host users and file paths remain text. Prompt token resolution changes that meaning, and pasted-image uploads have no destination in a source-control text write.

### Why host text editors take the body's type and one shared line count

The editor writes what the description and comments render as: `typography-markdown`, the same 14 px the rendered body uses, instead of the 16 px browser default the composer host would otherwise inherit. The description and a comment edit are one component with one 12-line scroll cap (`REFERENCE_EDITOR_MAX_LINES`), because per-call-site caps (a body at 8, a comment at 4) had left them too short to read the text being written. The cap is not a prop: a call site that sets its own can silently shrink the window again. A thread reply uses the same editor, so a reply is written at the type and the shortcuts it is read at, and Escape closes the reply wherever the caret is; the text stays in the reply's own state and comes back when the reply opens again. That Escape is marked handled, so a surface that dismisses itself on Escape checks `defaultPrevented` first (`MobileFullscreenSurface`) and the phone board page does not close with the reply. The editor offers the emoji list on `:` like every other text area; an open list takes Escape first, so the reply stays. It is borderless where it opens inside a thread or a comment, like the editing it replaces; the board's always-visible comment box passes `field` and keeps a text field's edge and fill, because nothing else marks it as a place to type.

### Why PR statuses subscribe through the store and not an effect

React checks the store version again after subscribing. This catches an answer that arrives between rendering a cached list and subscribing, which an effect subscription can miss and leave its row and preview loading.

### Why a failed batch read waits out a pause before it is asked again

`usePullStatusGroups` asks on every change of the store, so it also sees the change its own failed answer writes. With only a ready value counting as fresh, a failing GitHub read was asked again as soon as it failed, about 20 times a second, each passed on to GitHub. The error record now holds when it failed and how many times in a row, `ensureMany` skips it until its pause is over, and a timer marks the record when it is, which wakes the list. The timer's mark ends the pause on its own, since a timer can fire a moment before `Date.now` says the pause is over.

### Why the reviews row holds one entry per person and not one per record

The host answers the same people three ways: the requested roster, `reviewerStates` and the review records. Two rows made one person appear twice with different words, and a dismissed review could read as dismissed in one row and as awaiting review in the other. The entry joins the three by login and keeps the person's records for its actions. A dismissed record sets the shown state because some hosts report its reviewer as pending, which is also why the row reads dismissal from the record and not from `reviewerStates`.

### Why review actions take the caller's write context and a host permission, not the refresh handler

The menu first appeared wherever the preview had a refresh handler and a signed-in account, which includes linked and read-only previews, and on accounts the host then refused (GitHub Triage, a Gitea non-admin, a closed pull request). The caller now hands over the write context it already grants thread replies (`ReferenceThreadActions.reviews`), and the host answers `canDismissReviews` per change request, so the board offers only a write the host will accept.

## Files

| File | Owns |
| --- | --- |
| `useReferenceBrowser.ts` | The state both the picker and the board read: repository tab and filter, the provider's descriptor and term, search, highlight, the previewed item and its details, arrow and Ctrl+N/P keys. |
| `ReferenceBrowser.tsx` | The parts both lay out: tabs (repository source only, the change-request tab named by the provider's term), search filling the row with the one filter menu (32 px, like the tabs) whose panel also holds, for issues and change requests, the labels checklist, the list with its loading, failure, empty and not-connected states. |
| `referenceFilterPanel.tsx` | The filter panel the board, the picker dialog and the pull request pickers share: a trigger (the summary in full, or a bare icon), radio groups, a label section, an optional Clear filters row, and the phone sheet. Each caller supplies its own groups and summary. |
| `useRepositoryLabelReader.ts` | Reading the filter's label choices, while its panel is open: the project the folder's repository is bound as, or the path its primary remote names for one nobody bound. |
| `labelWrites.ts` | Label sets the app wrote, held over the lists for two minutes so a lagging search index cannot bring the old set back. |
| `ReferencePickerDialog.tsx` | The picker around them: checked items, the diff switch, Enter/Shift+Enter, confirm. Desktop shows the list and a preview side by side; mobile opens the preview in place of the list. |
| `usePreviewReturnScroll.ts` | The phone's in-place preview: keeps the list's scroll position while an item takes its place in the sheet's one scroll area, and starts each preview at its top. |
| `ReferencePickerRow.tsx`, `ReferencePreview.tsx`, `ReferenceMetaEditors.tsx` | What a row and the preview show; `ReferenceMetaEditors.tsx` holds the meta row, the assignee row and the load-error line. State colours are the theme's PR tokens through the sidebar's rule (`lib/source-control/prVisualState.ts`). |
| `useReferenceImagePreview.tsx` | Opening the preview's pictures in the chat's image viewer. |
| `referenceSources.ts` | Which read context and which read a list or preview comes from (by the provider's features), which cache, and its key. |
| `listBackedReferences.ts` | Pages, lookups and previews of a provider without a reference search, from the neutral list reads. |
| `acrossRepositories.ts` | Which folders a list across repositories asks, and which it leaves out and why. |
| `projectUploads.ts` | Attachments written as project paths, rewritten for display. |
| `referenceCache.ts` | Stale-while-revalidate lists and values. |
| `liveReferences.ts` | The followed live state laid over listed items and PR statuses. |
| `PullStackRows.tsx` | A PR's stack map in the preview. |
| `ReferenceReviews.tsx` | A change request's reviews under its decision: one entry per person with the state they gave and the actions their review record allows (dismiss another account's review with a reason, restore a dismissed one where the host can, withdraw the viewer's own approval where the host dismisses only its own), and the reviewer picker at the end of the same row. |
| `reviewerEntries.ts` | Joining the requested roster, the host's reviewer states and the review records into one entry per person, ordered by state. |
| `ReviewerChip.tsx` | A reviewer's avatar, login and state marker, shared by the Reviews row and the reviewer picker. |
| `reviewDismissal.ts` | Which reviews the viewer may dismiss, by the host's dismissal mode, and which are the viewer's own approval to withdraw. |
| `ReferenceMetaRow.tsx` | The preview's label/value row, shared by the detail rows and the review list. |
| `resolveComposerReferences.ts`, `useAttachReferences.ts` | Turning confirmed items into composer chips with their full context. |
| `referencePickerItems.ts` | Item union (`source: 'repository'`, or `source: 'tracker'` with its `provider`), sources (`'repository'` or `` `tracker:${id}` ``), keys, number labels, state looks, filters. |

## Providers

The repository source lists the project's issues and change requests on
whichever provider hosts it. What the UI does with a provider comes from its
descriptor (`lib/source-control/providers`, *Provider registry* in that
module's documentation), never from its id:

- The read context is the one whose provider comes first by registry `order`
  (`useRepositoryReadContext`); the host named while no account works, and the
  provider a project is remembered under, follow the same order
  (`useRepositoryHost`, `useRepositoryReferenceProvider`). Remotes are
  recognised on each provider's default instance
  (`defaultSourceControlIdentities` in `lib/source-control/identity.ts`) and on
  every connected account's instance.
- `features.referenceSearch`: pages come from `sourceControl.references`;
  without it they come from the provider-neutral `issuesList` /
  `changeRequestsList` (`listBackedReferences.ts`, page number as cursor, the
  same state and whose-items filter). There a number (`#12`, or with the
  kind's own prefix, `!12`) or a link the provider's URL patterns read as an
  item of this kind on this provider is read on its own, not searched for; a
  link to another provider's item is searched as text.
- `features.referenceDetail`: the preview's detail comes from `referenceDetail`;
  without it from `issueComments` / `changeRequestContext`.
- `features.listStatuses`: open PRs' checks are asked with the list
  (`changeRequestListStatuses`); without it they come only from the followed
  live state (*Live state of listed items*).
- `features.projectUploads`: attachments are rewritten (`projectUploads.ts`).
- `features.absoluteProjectUploads`: those attachments sit at absolute URLs on the instance's hosts rather than at project paths (GitHub).
- Wording and marks: the change-request tab, search placeholder, picker title,
  board title and not-connected text are chosen by the descriptor's term
  (`pullRequest` or `mergeRequest`) with its label as `{provider}`; the dialog's
  mark is `ProviderIcon`; numbers read with the descriptor's prefixes
  (`referenceNumberLabel`: `#12`, `!12`).

Every `RepositoryReference` names its provider: the web adapter
(`packages/web/src/api/repository-references.ts`) stamps the items it reads
with the read context's provider, and list-backed items take it from the
neutral issue or change request. The neutral issue carries no close reason, so
a closed list-backed issue reads as done.

### Why the read context waits for the provider list on a first visit

Which read a list or preview takes depends on the provider's features, and a
cache key does not carry the read path. On the very first visit to a runtime
there is no remembered list, so until the server answers every provider would
read as the generic fallback with every feature off: a GitHub project would be
listed list-backed, cached, and kept after the real descriptor arrived.
`useRepositoryReadContext` therefore answers "still loading" while the registry
holds nothing and has not answered; a failed answer with nothing held (`error`)
reads providers through the fallback rather than waiting forever.

### Why item keys carry the kind on every provider

`referencePickerItemKey` is in memory only. Choosing the marker from the
descriptor (`sharedNumberSpace`) would have to thread descriptors into every
caller that keys a selection (New Worktree, attach), while marking every change
request `!` and every issue `#` keeps keys unique on any provider: where both
share one number space only one of them can exist.

## Discussions

A provider whose descriptor has `features.discussions` (GitHub) gets a third
repository tab, Discussions, in the picker, the board's switch and New
Worktree; elsewhere the tab is absent, and a remembered Discussions tab reads
as Issues (`useReferenceBrowser`) once the host is known; until the provider
list and the project's host are known it waits on Discussions instead of
listing issues and switching. Discussions come only from the provider's
own search (`referenceSearch`, `referenceDetail` with `kind: 'discussion'`);
the list-backed reads have none and refuse the kind.

- The list loads only while its tab is open: the background read that makes
  switching between issues and change requests instant leaves discussions out.
- Filters: open, unanswered (open questions in a category that takes
  answers), closed, all; anyone's or the user's own, remembered per repository and kind like
  the others.
- State looks (`discussionStateLook`): open in the open colour, with a
  check while its answer is chosen; resolved in the merged colour; outdated
  and duplicate in the closed colour. Rows add the category (its emoji and
  name) and upvotes; the preview adds category, answer status, upvotes and a
  lock note.
- Comments are threads: each comment's replies sit under it, and on the board
  and in a Tracker tab each takes a reply (`threadActions`, `replyTo` the
  comment's id) and, in a category that takes answers, Mark or Unmark as
  answer where the host says this account may; the chosen one wears an
  Answer badge. The reply box at the bottom writes a comment of its own, and
  is left out of a locked discussion this account may not comment on. The
  state pill closes an open discussion as resolved, outdated or duplicate, or
  reopens a closed one, offered only while the detail does not say this
  account may not (`canChangeReferenceState`); labels edit as one set.
- A conversation comment is edited and deleted from a "..." beside the
  send-to-agent button that shows on hover, and a thread's replies carry the
  same menu: Edit turns the comment's body into the composer's Markdown editor
  (`ReferenceMarkdownEditor`), seeded with its text, Enter breaking the line
  and Mod+Enter saving, and the host's own comment edit sends the trimmed text
  with that comment's id; Delete asks first in the app's dialog, naming what
  disappears, then removes the comment. Both are offered only where the
  surface passes `commentActions` (the board, a Tracker tab and the branch's PR
  tab do; the picker does not), never for a linked item, and only on a comment
  the host gave an `id` with neither a line nor a review verdict; the provider
  must also publish `features.commentEdit`, since posting a comment is not
  permission to change one (an extension declares it, and a host that only
  posts publishes none); Edit shows where `canUpdate` is not false and Delete
  where `canDelete` is not false, GitLab and Gitea answering an explicit false
  for someone else's comment. `sourceBoard/updateItemComment.ts` picks
  `changeRequestCommentUpdate`/`Delete`, `issueCommentUpdate`/`Delete` or
  `discussionCommentUpdate`/`Delete` by the item's kind, and each write reads
  the item again. One write per comment runs at a time, Cmd/Ctrl+Enter saves
  and Escape cancels, and a refused save keeps the editor open with the text
  and the host's message. A half-typed rewrite is kept the same way
  (`referenceCommentDrafts.ts`), under the runtime, the preview's folder (whose
  binding picks the account) and the item's URL as well as the comment id: a
  comment id is unique on one host only, so another host's or account's
  comment with the same id never opens on that text. A coarse pointer always
  shows the menu button, which hover alone cannot reveal.
- Attached, a discussion becomes a `repository-discussion` chip and context
  part: `Source control discussion context (JSON)` with the listed item (its
  description as the list cut it, `bodyTruncated` saying so), its newest
  comments with their replies and which one is the answer
  (`resolveComposerReferences.ts`). The session keeps it as an `external`
  link under its canonical address (`buildLinkedDiscussion`), the id an
  agent's link to it gets too, so every client keeps it and newer ones read
  it as a discussion: the sidebar and work status show it among the issues,
  coloured as an issue reads (resolved done, outdated and duplicate dropped).
- New Worktree starts from one the way it starts from an issue: a new branch,
  `discussion-<number>-<slug>`.

## Lists and the cache

- A list is cached per key `[runtime, account or tracker and its account, project, kind, filter, search text]`. Tracker item details are cached per `[runtime, tracker, site account, normalized site origin, itemId]` using the connected account on that site from `trackerAccountIdOn`. When `useTrackerAuthStore` reports an authoritative disconnect for a tracker, site, or account on the active runtime, `referenceSources.ts` forgets the affected entries from the tracker detail, list, and saved-filter caches while keeping entries for connected sites intact. Switching tabs or filters, or reopening the picker, shows the cached list at once; one older than 60 s stays on screen while it refreshes in the background. `revalidateReferences` makes every mounted list, preview and PR status check its age again.
- A background refresh reads page one again. A list still on its first page is replaced by the answer. A list with more pages loaded keeps them: the fresh page one comes first, then every shown item it does not hold, in the order they were shown, each with the read stamp of the page it came from, and the next page is asked from where the last loaded page ended. Every page is merged by item key (the reference's URL, with the folder in a list across repositories; a tracker item's id), so an item that moved onto page one, or that a later page repeats after new items pushed the rest down, is shown once. A forced read (Retry, the board's refresh button, the read after a change made through the app) starts the list over from page one.
- A failed first load is an `error` state with Retry. A failed refresh keeps the shown items and shows the error above them. Failure never becomes an empty list.
- A read that starts the list over takes a generation no earlier read of the cache had, so a key forgotten and loaded again never accepts an answer from before; an answer or a later page from an older generation is dropped. A background refresh that keeps the loaded pages leaves the generation alone, so a page already on its way still lands.
- Keys someone is subscribed to are never evicted; the 40-entry bound is a soft target.
- After a label write through the app, the written set holds over every list showing the item for two minutes (`labelWrites.ts`): a host whose lists come from a search index (GitHub) can answer the old set for a while after the write succeeded, and a re-read must not bring it back. The written set also decides whether the item belongs to a label-filtered list: it leaves one it no longer matches, and comes back at its place in the list it was edited in when that list's answer dropped it while it still matches. The held set is the labels the list showed with the user's ticks and unticks applied; a label someone else added on the host meanwhile stays there and shows once the hold ends; colours come from the item's labels and the repository's list the picker read.
- The end of the list asks for the next page each time a page lands while it is still in view, not only when a row is added: a host that narrows on its own side after reading (Gitea's labelled pull list, the review-requested search) can answer a page that keeps no row. The empty text waits until there is no next page. A failed page waits for Retry.
- Searched pages come from `sourceControl.references`, `GET /api/source-control/<provider>/references` (server: `packages/web/server/lib/github/DOCUMENTATION.md` for GitHub); the preview's detail from `referenceDetail` and PR colours from `changeRequestListStatuses` go through the same provider prefix, read with the project's read context (`useRepositoryReadContext`): the account its binding names, or the current account of the host for a repository nobody bound. List and preview cache keys carry that account. Tracker lists use `trackers.list(provider, …)` with the filter's state, whose items (`me` or `created`) and priority, combined; picking in the filter menu keeps it open. The state menu is the descriptor's `stateFilters` in its order (Linear adds In Review and Duplicate), and people and priority appear only where the descriptor's `capabilities.filters` offers them; a filter the tracker does not offer reads as its default. The last filter is remembered per tracker for the app run.
- On a phone the filter is one bottom sheet (`MobileOverlayPanel`) with the same parts as sections, the label search among them; opening it leaves the keyboard closed until the search is tapped, and picking keeps it open.
- Labels narrow the list from the one filter menu (`ReferenceBrowser.tsx`, drawn by `referenceFilterPanel.tsx`), in a section under People: a search field over the host's labels, each with a check, and a Clear row once any are chosen. Each check or uncheck applies at once — `selectRepositoryFilter({ labels })` with the whole selection, kept per repository and kind — and the panel stays open for the next one. The trigger names the chosen labels in its summary (`Open · bug`, then `Open · bug +2`), and its tooltip lists them all; nothing beside the trigger is a second control. A chosen label the host no longer lists still shows checked and can be unpicked there. Labels are read with `sourceControl.referenceLabels` for the repository's project when the panel opens and never on mount; a read still loading shows a spinner, a failed one shows the failure and leaves the selection as it was, and the empty answer says there are no labels. Issues and change requests offer the section; a discussion and a tracker do not, and neither does a list across repositories, which has no single project to read labels from and is never narrowed by a set remembered from one repository (the across request and its cache key leave `labels` out). The search field keeps its own typing and arrows (the list is `Command`, and the field stops the menu's keys from eating them) while Escape still closes the panel.
- The state, people and labels filter is remembered per resolved repository and tab in `openchamber.repositoryFilters.v1`, keyed by the repository's provider, instance and `owner/repo` as `repositoryFilterKey` resolves them: two clones of one remote share an entry, and a fork clone and its upstream keep separate ones whenever their resolved coordinates differ. It is restored before the list's first read, which waits for it (`filterPending` in `useReferenceBrowser.ts`), not when the panel opens. VS Code shows neither the board nor the composer's linked-reference chips, so the filter is unreachable there. Labels are capped at 20, the most the list routes read: once 20 are chosen the panel disables the unchosen ones and says so, so a 21st is never dropped without a word. There is no entry for the list across repositories, and a saved state or people the tab no longer offers reads as that field's default rather than being sent.
- Where the host parses qualifiers out of the search text itself (`descriptor.features.advancedSearch`, GitHub only), the field names them in its placeholder and the controls those qualifiers decide read as taken over: typing `is:closed` or `state:` names the status group after the qualifier (`Status · is:closed`), ticks none of its choices since the control no longer decides, and disables them, typing `assignee:`/`author:`/`mentions:`/`review-requested:`/`reviewed-by:` does the same for people. The host applies the typed qualifier and ignores the control, so the control must not pretend to decide. Labels are not marked: a typed `label:` and the checklist both narrow the same list, and the list builder drops a typed qualifier it would otherwise repeat.

- An open PR turns orange on failed checks or a conflict, as in the sidebar; checks still running keep the open colour. A page does not carry that (mergeability alone made a 30-PR page about three times slower), so once the list shows, `useRepositoryPullStatuses` asks `references/status` (where the provider has `features.listStatuses`) for the open PRs it lists, ten per request and all at once (a whole page in one query takes GitHub about ten seconds, at the edge of the request timeout), and the rows and the preview recolour when it lands. The preview's Checks line shows the same status as the row; until it arrives, the previewed PR's own detail carries its checks (GitHub's head-commit `statusCheckRollup`, summarized like the batch; GitLab's pipeline). On the board the totals open `SourceBoardChecksDialog`, which reads the PR's runs, steps and failed annotations through `useChangeRequestContextStore` (the PR panel's cache) when it opens, and again while runs are still going. `components/views/git/CheckRunList.tsx` draws the runs for both. Statuses are cached per PR and head commit. Until a status arrives, or when it fails, a PR reads as open. A failed status counts as asked for a pause, 5 s after the first failure and doubling up to 5 min while it keeps failing; when the pause ends, the list asks once more. An answer clears the pause, and the board's refresh forgets it and asks at once.

### Why a background refresh merges page one and does not read every loaded page again

Replacing the list with page one took away the pages the user had loaded, and with them the item open in the preview, every minute and on every return to the window. Reading all loaded pages again would cost one host request per page on each return (GitHub's search answers 30 rows a page), so only page one is read and the rest stay as loaded. The price is that an item that left the list's filter stays until the list starts over (a forced read, another filter or search); for a followed item the live state laid over the row still shows what happened to it. Dropping items missing from the fresh page one would lose the ones new items pushed onto page two, which the old cursor never asks for again.

### Why a written label set holds for a while and not until a read agrees

A list read that agrees with the write does not prove the next one will: the server answers lists from a short-lived cache, and the search index can still serve the old set to another page or filter. Holding for a fixed two minutes covers the index's usual lag, and ending the hold then keeps a later change made on the host's own site from being hidden. Returning the host's own label list from every provider's write would change the mutation result contract of each host and extension for a set the succeeded receipt already confirms.

## Live state of listed items

A list and the statuses asked for it are what the host said when they were
read. While a surface is on screen (the picker, the board while open, a
Tracker tab while shown), the open items its list shows are also followed
through the server's tracked items (`liveReferences.ts`, `lib/trackedItems`,
server `tracked-items`), the same live state behind the sidebar's badges: the
server reads them on a cadence (30 s while checks run), after an agent turn,
after a change made through the app and on the board's refresh, and pushes a
state only when it moved. A followed state answered after the list was read is
laid over the row: a PR's state, draft, title, head commit, checks and
mergeability, an issue's state and title, a tracker item's state (name and category) and title. A
GitLab merge request gets its pipeline colour this way, which no list status
carries.

- Followed items are read with the account the list was read with
  (`accountId` of the read context), so the same PR on the sidebar and the
  board is one item on the server.
- Each page of a list, and each PR status, counts as read 30 s before it
  arrived, the age of the server's own short-lived answers
  (`provider-read-cache`), so a followed state from just before it still wins
  and an older one never does. A read forced after a change or a refresh
  (`ReadStamp.forced`: a retry, the read after a write) is answered anew and
  counts from when it arrived, so a change the user just made is never
  replaced by the state from before it.
- At most the first 50 open items of a list are followed (the server reads
  GitHub PRs 25 to a query, sequentially); the client sends
  at most 300 items in all, the server's limit, the surfaces declared first in
  full. The list on screen is followed, never the other tab loaded in the
  background or a board kept mounted while closed.
- What joins or leaves a list (a new PR, a PR merged out of an open filter)
  still waits for the list to be read again: on open, on window return and
  after an agent turn finishes, for lists read more than 60 s ago.

### Why followed items and not reading lists again on a timer

A list that stays on screen used to show what it read until the window lost
and regained focus, so a PR whose checks finished meanwhile stayed orange. A
client timer would read whole pages (GitHub search, ten-PR status batches) and
send them over a relay that is paid per byte even when nothing changed. The
server already follows the sidebar's items on a state-based cadence and pushes
only changes, so listed items join that set; the sidebar, the board and the
Tracker then show one state for the same PR.

## Preview and attach

- Desktop previews pin the item header above its divider and the action footer below the scroll region. The metadata grid, description and comments scroll together for repository and tracker items, a divider below the grid as on mobile. Mobile keeps the whole preview in one flow. Where the phone shows the preview in place of the list, in one scroll area, it starts at its top, and the list's offset is kept while it is away and restored before the return paints (`usePreviewReturnScroll`).
- The preview shows the list item at once and asks for the rest of the item the highlight rests on (250 ms after it stops moving): GitHub comments, and a PR's size, review and newest commits, from `references/detail` with the same read context (a GitLab merge request's pipeline, commits and verdicts come with its detail, read with `includeTimeline`); a tracker item's description and comments from `trackers.get(provider, id)`. Both land in value caches: going back to an item shows what was already read at once, without waiting out the 250 ms, and attaching a previewed tracker item reuses the answer. A change request's `pull.reviewerStates` names each reviewer and the state they gave where the host answers, and stays absent when it says nothing. The Reviews row holds one entry per person, joined from the requested roster, those states and the review records: the state marker and login, then the menu their record allows, and the reviewer picker last. A person only asked to review reads as awaiting review. A host that answers neither states nor records keeps the plain requested reviewers, without a marker, and the row says None only when the host confirmed an empty list (`reviews` or `reviewerStates` answered `[]`), never because a read failed. The menu needs the caller's write grant and the host's permission: the thread actions a caller passes carry `reviews`, the write context and refresh it already uses for replies (`useThreadActions`: the board, a Tracker tab and the branch's PR tab pass them, the picker does not, and a linked item gets none), the item is not linked, and the detail says `pull.canDismissReviews: true` for this account. A refresh handler alone never enables it.
- An issue's, discussion's or change request's title and description edit in place: a pencil beside the preview's refresh button turns the title into a one-line field and the description into the composer's Markdown editor (`ReferenceMarkdownEditor`: Markdown source, no chat tokens, no pasted images), seeded from the item and, where the detail carries it, the whole description. The host's own edit sends the trimmed title with the body (`issueUpdate`, `changeRequestUpdate`, `discussionUpdate`), then the item is read again. The pencil is offered only where the surface passes `onSaveText` (the board, a Tracker tab and the branch's PR tab do; the picker does not), never for a linked item, only where the provider's features allow that kind (`issueEdit`, `changeRequestEdit`, `discussions`), only once the item's detail read has landed or failed, never where that read answers `viewerCanUpdate: false` (a host that never reports it, Gitea, Forgejo or Gerrit, keeps the pencil), and never on a list body cut at 20 000 characters when the detail brings no whole one. The title row carries its own **Save** and **Cancel** beside the field; Enter in the one-line title saves (a description keeps Enter for a new line), Cmd/Ctrl+Enter saves from either field, Escape cancels, and a save already in flight does not start again. Save and Cancel sit on the title row, and on a coarse pointer they sit under the description too, since the title row scrolls away. Unsaved text is kept per item and runtime in `referenceTextDrafts.ts` and restored when the editor opens again; Save and Escape drop it, and the keyboard returns to the pencil. The board shows the next row in the same mounted preview, so the open editor and a save in flight belong to the item they started on: another item shows its own text, saves through its own `onSaveText`, and is neither held nor closed by an earlier item's save finishing.
- A PR's thread is its activity (`referenceTimeline.ts`): comments, review verdicts and commits by time, commits in a row grouped, so a review reads next to the commits it answered. Comments made at the same moment as a commit come first in both directions. Each commit names its author: the host account with its avatar on GitHub, the name git recorded on GitLab.
- The preview's action row ends with a display menu (`more-2`, `previewDisplayMenu.tsx`) whose two switches are profile display preferences (`stores/useReferencePreviewDisplayStore.ts`): **Newest first** mirrors the activity (see the decision below) and **Collapse description**, off by default, keeps a description to about nine reading lines, fewer when the window is short, behind a soft bottom fade with Expand/Collapse (`CollapsedBody.tsx`). The body clips with `oc-row-clip`, never `overflow-hidden`, which the touch rules turn into a scroller: on a phone a swipe over the clipped text scrolls the preview, and the hidden text is reached only through Expand. The fade masks paint, not pointer events, so links in the visible part stay clickable; while the body is clipped, the controls the cap cuts off stay out of the tab order until Expand, and a late picture or async body that grows the description brings the control back. A refresh that changes the rendered Markdown without resizing it (plain text below the cut becoming a link) is measured again too. Expand keeps the same element tree, so the body is not remounted. What remains inside the visible part of the body stays reachable by keyboard. A body shorter than that height keeps its natural size and gets no control, and an empty body keeps the "No description" line. The menu is present on every surface that mounts the preview, including one whose detail has not arrived.
- An issue's or change request's detail also names the items that mention it (`references`, a `SourceControlReferenceLink` each: kind, number, url, optional `repo`, `title` and `author`, `createdAt`, `willCloseTarget`), and they join that timeline as rows of their own, ordered by `createdAt` among the comments and commits. A row shows the mentioning account's avatar and login, its relative time, then "mentioned this in" and a chip for the item: `#N` when its `repo` is the previewed item's own `owner/repo`, `owner/repo#N` otherwise, and `#N` when the host names none (GitLab's system notes), whose `title` is absent too and so has no tooltip. Clicking the chip opens it through `useOpenChatLink`, so the Tracker shows it when it can, while a modifier-click stays with the browser. Read only. A discussion has no such rows: GitHub exposes no timeline for one. Only the Source Board asks for them (`useReferenceBrowser({ crossReferences: true })`, which reaches the hosts as `includeReferences`); the chat link picker, the Tracker and the Git view's PR preview make none of these reads and show no rows, even when a provider sends `references` unasked (the detail read drops them), and the detail cache keys the two kinds of read apart. The reads are optional: a failed or malformed cross-reference read costs its rows, never the item's comments or detail.
- Descriptions and comments render with `allowRawHtml`, sharing the Files preview's Streamdown processing and restricted rehype policy in `chat/markdown/streamdownPlugins.ts`. GitHub screenshots, tables and disclosures show; scripts, author styles and application classes are excluded. Media components preserve safe image dimensions and aspect ratios. Tracker items and the Git view's PR section use this same renderer.
- Inside a preview, `#12`, `owner/repo#12` (`!12` where change requests have their own prefix), `@someone` and commit ids link the way the item's host links them (`referenceLinks.ts` provides the item's repository to every body; `chat/markdown/remarkRepositoryReferences.ts` builds the links from the descriptor's URL patterns). Code, existing links, words and paths stay text, and a run of hex counts as a commit only with a digit and a letter in it. A provider without `urls.commit` or `urls.user` gets no links for those. The links open like any link in item text: an issue or change request in the Tracker, a commit in the Diff view when the folder the item was read through has it (`useOpenChatLink`), else on the host. Only the desktop app looks for the commit first: knowing whether the repository has it takes a git read, and a browser opens a new tab only right inside the click, so on the web a missing commit would open nowhere. The SHAs of a PR's commit rows open the same way.
- Emoji shortcodes (`:tada:`) in item text read as emoji, the way the host shows them; hosts send the shortcode as written. The names are GitHub's (`gemoji`), loaded from `lib/emoji/shortcodes.ts` only once a body holds something shaped like a shortcode, so a preview without one never loads the table. Code keeps its shortcodes, and an unknown name stays text. Chat does not convert them: agents write the emoji themselves.
- Descriptions and comments opt into `singleTilde` strikethrough, preserving GFM's `~text~` rendering on GitHub. Chat requires `~~text~~` so prose ranges remain literal.
- A link past the project's fork network is read through the same read context with `linked` set (`useRepositoryReferenceList({ linked })`), where the link's provider and instance are the context's. Its items carry `linked: true`, which every later read of them follows (detail, statuses, uploads, the attach reads) and which keeps everything that acts on the item away: the Tracker and the board pass no write context, and the diff offers no review or open-in-editor. A folder that is not a repository, or a repository without remotes, has no read context to follow, so its links are read with the account connected to the link's host (`useReferenceReadContext`); that context names no remote, so it offers no Changes or Walkthrough. A project whose remote is on another host still sends the link to the browser. The first lookup stays the project's own, so an item of the network keeps its actions.
- Where issues and change requests share one number, `#12` links the issue page, which the host forwards to a change request. The Tracker reads such a link as an issue first and, when no issue has that number, as a change request (`TrackerItemView`).
- A review comment's ```` ```suggestion ```` fence (GitLab's `suggestion:-0+2` too) draws as a suggested change: a diff of the lines the comment sits on against the suggestion. Those lines come with the comment as `excerpt` where the host sends them (GitHub, from the thread's diff hunk); without them the suggestion shows as added lines. Copying the block copies the suggested code.
- Clicking a picture in the description or a comment opens the chat's image viewer (`useReferenceImagePreview.tsx`) with every loaded picture of the item, in page order, so the arrows step through them; a picture inside a link keeps opening its link. Escape closes the viewer alone, never the picker dialog under it. The viewer's chunk loads on the first click, and nothing runs while it is closed.
- `chat/markdown/MarkdownMedia.tsx` owns video nodes: a Linear upload written as a video-named image, a GitHub `user-attachments/assets` URL alone on its line, or a safe raw `<video>`. Linked pictures retain their link behavior. Controls and load/error recovery belong to the video component; the Markdown body has no container-wide video fallback listener. Original source metadata stays separate from authenticated playback URLs.
- A provider with `features.projectUploads` rewrites attachments in the displayed description and notes, outside code, to `GET /api/source-control/<provider>/uploads/:secret/:filename` with the preview's read context and the URL token, kept fresh while such an item is shown. GitLab writes an attachment as a project path, `/uploads/<secret>/<name>`, readable only by signed-in members; a picture or clip goes to the route and a link to any other file to the file on the host. GitHub writes pictures as absolute URLs and publishes no relative project uploads, so the GitLab path rules are off for it; a `user-attachments/assets` URL, or a `blob?...&raw=true`, `raw` or `raw.githubusercontent.com` URL of the preview's own repository that is a raster image (an SVG keeps its URL, and a repository clip keeps it so the browser still gets byte ranges, which the Contents read does not serve), is rewritten to the same route with the source URL in the secret, and the server reads it with the bound account's token: a private repository's picture then renders without the browser holding a github.com session. A file of another repository and a signed `private-user-images.githubusercontent.com` address are left as written. Only Markdown images and the `src` of raw `<img>`, `<video>` and `<source>` are rewritten; on the relay a raw `<video>` or `<source>`, and a Markdown image the renderer plays as a video (a video filename in its URL or alt text), keeps its URL. On the relay a URL the browser loads itself never enters the tunnel, so a picture keeps the bare route and the media owner reads it through `runtimeFetch`, and a clip points at the file on the host, showing a link when it cannot play there: clips can be too large to read whole. A GitHub clip keeps its original URL, because the uploads route has no GitHub file path to point at. The text attached for the agent keeps the host's path. That is why `ReferencePreview` takes the item's `directory`.
- Attaching reads the full context the agent receives through the provider-neutral source-control reads (`issueGet` + `issueComments`, `changeRequestContext`) with the same read context: issue with all comments, PR context with the diff only when "Also send the diff" is checked for that PR, tracker item with comments. Chips and context parts use the provider-neutral kinds `repository-issue`, `change-request` (with its provider) and `tracker-item` (with its tracker). A tracker item's agent text is `lib/trackers/itemContext.ts`: `<Tracker name> issue context (JSON)` then `{ item, comments }` in the neutral tracker shape, the same for every tracker. Each item resolves on its own; the ones that fail stay checked in the picker with the reason, the rest attach.
- Children (Linear sub-issues), where the tracker's `children` capability says so: a child's row names its parent above the title, a parent's row shows how many children are finished (`2/5`, or `20+` when the list counted only the first 20). The preview has a Parent row and, once the detail lands, a Sub-issues section. Clicking either previews that item through `openItem`, kept like a pinned item while the list does not hold it; the picker and the board both pass `onOpenTrackerItem`. A parent or child comes without labels, so the preview takes labels and parent from its detail when it has one. Labels and priority likewise show only where the `labels` and `priority` capabilities say so. A provider's own `fields` (`TrackerItemMeta.tsx`) show only with the `fields` capability, under Priority, from the newer of the list and detail reads alone: both reads carry the same fields for a revision, so a row the newer read lacks is gone rather than kept from the older one. The label column is `fit-content(40%)`, and provider labels and values wrap anywhere in their own direction (`dir="auto"`), so a long unbroken label cannot push the value out of a narrow preview. The agent gets the parent and children with the item's JSON.
- The composer keeps attached items as a list (`chat/composer/composerReferences.ts`). The same item attached again replaces its chip in place.
- An attached item carries no guessed intent: the agent gets a one-line label of what it is and its content, with no hidden instruction or canned "review this" prompt, and the user writes what they want. Every flow that starts from an item (an issue, PR, tracker item, discussion, extension item, failed check or PR comment) opens a draft with the item as a composer chip and sends nothing on its own; a session started with a canned prompt would also run on a model nobody chose. New Worktree creates the worktree and hands the item to the new draft's composer; editing the branch name keeps the item, and only the chip's unlink button drops it (`NewWorktreeDialog.tsx`). The board's start actions do the same (`SourceBoardActions.tsx`). A button whose label states the intent (generating a commit message or a PR, resolving conflicts, plan flows) keeps its prompt. A new flow that sends a canned prompt with an attachment is turned into a plain composer attachment.

### Why the display switches are global preferences

Both switches say how the reader reads every item, so they are profile preferences that persist across items, sessions and surfaces. A per-item or per-session choice would reset on every row click and split one preference across the board, the Tracker and the picker. Their live copy remembers the host it was read from and reads both switches off on any other host, because a settings read skips keys it does not carry: a fresh host would otherwise show the previous host's choices. A toggle saves to the current host directly, as the session cost settings do.

### Why newest first mirrors the grouped timeline

Newest first changes only what is shown. `buildReferenceTimeline` returns the ascending timeline, and `ReferenceCommentsSection` mirrors it for display with `newestFirstTimeline`; Attach all reads the ascending, filtered timeline, each thread's root followed by its replies, whichever order is shown. `buildReferenceTimeline` groups commits in ascending order before it returns, so `newestFirstTimeline` mirrors that finished list instead of sorting descending again. It reverses the runs of entries that share a moment while keeping each run's ascending order, so a comment and a commit made at the same moment stay comment-first in both directions; each commit group's own commits still mirror. Sorting the singles down would flip that tie and could split commits that were adjacent ascending into separate groups, changing what the "N commits" line counts. An entry with no date counts as time zero: ascending it comes first in the order it arrived, and under newest first it moves with the other undated entries to the end. Tracker comments have no groups to mirror. With the switch off they keep the provider's array order, as before the switch existed; with it on the tracker sorts them by their own `createdAt`, newest first, with an undated comment after the dated ones.

## Changes on review hosts

Where the provider keeps revisions (`features.revisions`) and a change has
more than one, the Changes row starts with a revision picker, on the latest by
default; picking another reads that revision's files and diff with
`revision` (`useRepositoryReferenceDetail`, cached under its own key), while
the latest detail keeps naming the revisions, the votes and the submit
requirements. The Changes and Walkthrough links beside the counts
(`SourceBoardPullLinks`) take the picked revision into their source
(`{ kind: 'pr', …, revision }`), so the comparison, its file reads and the
walkthrough show the same revision as the counts; the comparison picker and the
walkthrough label name it by its short SHA. A change's private and topic flags show under its title, and
work in progress too unless the state pill already says Draft. Where heads are revisions rather than branches
(`features.branchHeads: false`) the branch row shows only the target branch.

On the board a votes host's reply votes on the labels the change names
(`SourceBoardVotes`) and only on the latest revision, the one the latest
detail names rather than the listed head; submit waits for the change's
requirements and names the unmet ones beside the disabled button
(`sourceBoard/mergeChoice.ts`). It also holds while the change's status says
it is not mergeable, and says so; when the latest detail could not be read it
says the requirements could not be read rather than staying silently disabled.
Submitting a change also submits every open change below it in its relation
chain (`status.stack`/`pull.stack`, the layers before it whose state is open),
so when there are any the line beside Submit says how many, and the
confirmation's title and message do too (`landsWithIt` in `mergeChoice.ts`).

## Stacked pull requests

A PR that is a layer of a stack (GitHub's own, or on GitLab a chain of merge
requests by branch) shows a Stack section in its preview, under the details
and above the description, read with its detail (`pull.stack`). It is a
section of its own, like a tracker item's children, because a list of
layers does not fit the one-line label and value rows. Its heading names the
layer's place (`3 of 3`, counted from the bottom); then the layers top first, each one line with its state, number and
title, the previewed one marked in its live colour, and the branch the stack
lands on last. Another layer opens where the surface opens items: on the board
in the board's own preview (read on its own, like a link), in the Tracker as a
tab of its own. A GitHub stack with more than one open layer links to its page
for Rebase stack, which GitHub's API does not offer, from the heading's end.

- Merge on a stacked PR says which open layers below it merge with it, and
  the toast says how many did. A merge GitHub queues or is still running says
  so; the live state shows when it lands.
- New branch on top (the board's attach menu, the Git view's branch PR) opens
  New Worktree on a new branch starting from the PR's branch, its local copy
  when there is one. The server records that branch as the new one's parent,
  so its comparisons and its PR target it, and GitHub stacks the new PR on it
  when it is created. Offered for open PRs whose branch is in their own
  repository; a fork's branch cannot be stacked on.

## Keyboard

Arrows and Ctrl+N/P move the highlight from the search field. Enter attaches the
checked items, or the highlighted one when nothing is checked; Shift+Enter
checks the highlighted item. Double-click attaches a row.

## Runtimes

Web, desktop and hosted mobile use it as above; Capacitor mobile gets the
in-place preview layout. VS Code never opens it: the composer offers only files
there.

## Board

`components/sourceBoard` is a full page over the chat area, opened from the
sidebar header (desktop and web, and the phone shell's menu; not VS Code). A
git project's menu in the sidebar opens it on that project's repository. It
uses `useReferenceBrowser` and the shared parts without checkboxes; the
preview's footer holds actions instead of what the agent gets.

- The board keeps its own project, tab and, per tracker, container (Linear team) per runtime
  (`stores/useSourceBoardStore.ts`). Switching them never changes the app's
  selected project. A tracker's tab is `tracker:<id>`; the `linear` tab and
  `linearTeamId` stored before trackers read as `tracker:linear` and Linear's
  container.
- On desktop and web the board stays mounted once opened and is only hidden
  (`invisible`, `inert`) while closed, so it reopens where it was left,
  whichever way it was opened (its button, a link): the previewed item, the
  search, both scroll positions, a reply draft. A reopen puts focus back in
  the search. A new project or tab still starts a fresh list. The phone's
  board page is not kept. It draws its own header: the close button and the
  scope picker share one row, then the switch, then the search with the
  filter beside it; an open item puts a back button and its number in that
  header instead, and takes the list's place in the same scroll area, which
  returns to where it was (`usePreviewReturnScroll`).
- What the board shows stays current through `sourceBoard/useBoardRevalidation.ts`
  and the followed live state (*Live state of listed items*). While the board
  is on screen, lists, the preview and PR statuses read more than 60 s ago are
  read again when it opens, when the window gets focus back and when an agent
  turn finishes.
- The repository tab is the project's host only, the provider
  `useRepositoryHostProvider` names. A tracker gets a tab only while an account
  is signed in (`useTrackerSources`), named by the descriptor's product name; a
  served tracker nobody signed in to is connected from Settings, which lists
  every served one. A project with no remote on a known host shows its
  connected trackers alone, or the no-source note with the project pickers
  when none is connected: an unconnected tracker tab lists nothing, and the
  board remembers its project, so such a tab would leave nothing leading back.
  `resolveBoardTab` (`sourceBoard/boardRepository.ts`) decides. Until the
  folder says whether it holds a repository and until every served tracker's
  status first arrives (`useTrackerSourcesPending`), the board shows a loading
  state instead of guessing. A failed status read is not a disconnect: it ends
  the wait, and the tracker keeps its tab if it was signed in before.
- On a tracker the scope picker is the container picker
  (`SourceBoardContainerPicker`). When the project offers no repository tab,
  the project and repository pickers stay beside it: they are the only way
  off the tracker for that project.
- The board reads one folder, `useBoardRepository` (`sourceBoard/boardRepository.ts`):
  the project's root when it is a git repository, unless a repository under it
  was picked. When the root is not one but repositories lie under it, the board
  reads one of them, or all of them together. A second picker beside the project
  picker (`SourceBoardRepositoryPicker`, a bottom sheet on the phone) chooses;
  it appears only when there is something to switch to (`choosable`), so an
  established root with nothing below it keeps its own row alone.
  Discovery is the Git store's (`ensureNestedRepos`), read only: the board never
  calls `selectNestedRepo` for browsing, so its choice is independent of the Git
  screen's. The choice is per project id in the persisted board choice:
  `repositoryByProject` (the single repository) and `allRepositoriesByProject`
  (whether all are listed; absent means all, unless a single repository was
  remembered before this existed). Updates merge into both maps, older data
  reads as empty. A remembered repository that is no longer discovered falls
  back to the first, which under an established root is the root itself. While
  the root is probed and the folder searched, a root without a remote shows a
  loading state instead of the no-remote one; a failed
  search shows an error with Retry and is never read as "no repositories"; a
  runtime without discovery (`'unsupported'`) stays at the root.
  The composer's picker and pasted links take this resolution with no stored
  choice (`useReferenceScope`, *Linked issues and PRs in the text* in
  `chat/composer/DOCUMENTATION.md`), without scanning under a root that is a
  repository.
- **All repositories** is the picker's first entry and the default for such a
  folder, offered only where `sourceControl.referencesAcross` exists and the
  root is no repository (`allAvailable`): an established root lists itself, and
  "all" of its repositories would only be the same one beside itself. A
  runtime without the route lists the first repository. Every runtime that
  mounts the board has it; VS Code has no board. The list, its search
  (including a pasted link or `#number`, which the server resolves) and paging
  come from one `referencesAcross` call per page
  (`useRepositoryAcrossReferenceList`) to one provider: the lowest-`order`
  provider among the folders' read contexts that has
  `features.referencesAcross`, with the contexts of the folders on it,
  gathered by `useRepositoryReadContexts` (one hook over the folders' bindings,
  `useRepositoryBindings`, not a loop; `partitionAcrossContexts`). It waits
  until every folder's context is known; its cache key carries the set of
  contexts asked, so a change in it lists again. A folder on another provider
  (`unsupportedProvider`, named) or one with no readable context is not sent; one the answer skips (`no-repo`, `disconnected`,
  `invalid-context`, `error`) is reported with the page (`ListPage.skipped`),
  and a later page adds to that list rather than replacing it. When the answer
  read no folder at all, the list fails if any folder failed, and otherwise
  reads as disconnected or as having no repository: a failure never shows as an
  empty list. A
  quiet note above the rows (`SourceBoardAcrossNote`) counts the repositories
  left out of the list, and its menu names them with the reason. Rows name
  their repository (the upstream-chip pattern, shown on every row). Each item
  carries `directory`, the folder it was read through, and everything per item
  uses it: detail (`useRepositoryReferenceDetail`), the read context of merge, ready,
  close or reopen, labels, reviewers, reply and the checks dialog, and Changes
  and Walkthrough. Open PRs' checks are asked per folder, each group through its
  own context and in batches, and a group that fails leaves the others
  (`ensurePullStatuses`). The pure parts are in `references/acrossRepositories.ts`.
- A repository link opened on the board (`repositoryFocus`, the phone and a window
  with no folder on screen; desktop opens links in the Tracker) from a session
  in such a folder lists all repositories first (`choiceForFocus`, decided in the board
  because discovery lives there, so it waits for the probe and discovery and the
  pinned lookup never runs against a stale single repository), remembers that
  as the project's choice, and opens the item in its own repository. A root that
  is a repository has nothing to list across, so the item is read through the
  repository its link names instead (`useLinkRepository`, the folder rule the
  Tracker uses): a submodule's item opens from an established root's board, its
  labels, comments and Changes links belonging to that repository, while the
  list and the remembered choice stay as they were. A runtime without the
  search is unchanged.
  Link lookup waits for repository discovery and candidate bindings unless the
  root already matches the link. Failed discovery keeps the link with Retry;
  it never triggers the external-browser fallback. The home directory is never
  scanned, including on retry, and cached discoveries there are ignored.
  Repository focus stays in the store until the preview opens and discovery
  settles, so resolving a remembered child can remount the list without losing
  the request. A discovery failure on a repository root leaves its list usable
  and shows a separate Retry even when no link is pinned.
- With one repository chosen (or a folder that is one), lists, preview, labels,
  reviewers, reply, merge and the other writes use that repository's read
  context. New session and Attach keep the project's root. Changes and
  Walkthrough of a PR from a repository under a root that is not one open a
  tab with that repository as `targetDirectory`, the request keyed by it
  (`resolvePullLinkTarget`, for the item's `directory`), so the views read the
  PR there and the Git screen's nested selection never moves; a session
  already inside the repository reads it as its own. The phone's Changes takes
  the request under the normalized folder the app shows, with the repository
  beside it (`usePullRequestSelectionStore.changesRepositories`): it shows that
  repository in place of the Git selection until the next request for the
  folder or a repository picked in its picker. Worktree actions (check out a PR, start an issue in a worktree) are
  not offered for these items: creating one needs the project itself to be a
  repository.
- The toolbar is one row: the scope (a project picker with icons and search,
  like the draft composer's; on a tracker a container picker, its containers
  from the tracker's project mapping, with the account in the same menu when
  the tracker connects several, `SourceBoardContainerPicker`), one switch for
  Issues, Pull requests and each tracker, then the search and the filter. The
  preview's footer is one row: where a tracker item starts and a PR's merge or
  ready on the left, and one
  Attach to session menu on the right: the open session (when the chat shows
  one, not a draft; the board closes and its composer takes the chip), a new
  session, or a new session in a worktree.
- A tracker lists one container or all. An item starts in its container's
  mapped project (`resolveTrackerMappedProjectPath`), else the mapping's
  default, else the board's project; the user can pick another for that item.
  Where the tracker can change states (`stateUpdate`), its state pill in the
  preview opens the container's states (`SourceBoardTrackerStatus`), ordered
  by category (triage, backlog, todo, in progress, done, canceled), then
  position and name.
- An issue, PR or tracker item a session links to opens from the work-status
  panel, the sidebar's badges and their tooltips, and links in chat while
  `openTrackerLinksOnBoard` is on (`chat/useOpenChatLink.ts`), all through
  `sourceBoard/openTrackerItem.ts`. On desktop and web it opens as a tab of
  the Tracker beside the chat on screen, read through the session's project
  without the app moving there (`lib/surfaces/DOCUMENTATION.md`, Tracker): the
  board is a catalogue people go to, and nothing opens it for them. The phone,
  which has no side panel, and a window with no folder on screen open it on
  the board instead, selected. The board moves to the session's project and
  tab and previews the item, read on its own (`focusRepositoryItem` with its
  link, `focusTrackerItem` with its tracker and identifier, then the browser's
  `pinnedItem`) while the search stays empty and the list as it was; the pinned
  lookup reads the folder the link's repository names rather than the one the
  list reads. A link
  finds that one item whatever its state, on GitLab too, where a number or link
  is read rather than searched. The board takes from that answer only the item
  whose link names the same repository and number (links are read through the
  providers' URL patterns, `isSameRepositoryItemLink`; the kind is part of the
  comparison only where the provider numbers issues and change requests apart),
  never just the first row, and
  each request is shown once, so the item shown for the previous link never
  answers for a new one. One the host does not know opens in the
  browser, and a tracker identifier its tracker cannot read is searched for. The phone opens the found
  item's preview. Cmd or Ctrl-click, VS Code, a session outside any
  project, a tracker while disconnected and links the board does not list open in
  the browser. Sidebar chips hand over their project's root path, so a
  worktree session or group outside the root resolves before the live
  worktree map has loaded (`SessionGroupSection`, `SessionNodeItem`). A
  badge's `+N` does nothing; its tooltip lists the others.
- A click on a pull request notification (desktop, web push, a page's own
  notification, the phone) opens the same way through `requestTrackerItemOpen`
  (`lib/trackerItemRequests.ts`), answered by `useTrackerItemRequestAnswers`
  (`hooks/`) through `TrackerItemRequests` (`sourceBoard/trackerItemRequest.tsx`),
  mounted in `WindowLayout` for main windows and, below the mobile actions
  provider, in `MobileAppScope`; VS Code mounts nothing. The same component
  takes the desktop shell's clicks (`useDesktopTrackerItemClicks`). It does
  not read `openTrackerLinksOnBoard`. It waits until the provider list and the
  projects are known, so a click that starts the app does not send an open
  project's item to the browser. A recognised item whose project is not open
  here opens in the browser: through the service worker's window for a tab that
  was already open, and on the web, in a tab the worker opened for the click
  (`itemTab=1`), by replacing that tab's history entry with the item's address,
  since the browser blocks a new window there; an installed web app keeps its
  window. The phone app's WebView refuses a window no tap opened, so there the
  page navigates to the item once the app is active and Capacitor hands the
  address to the system browser. It waits for that at most 5 seconds: a tap the
  user walked away from must not open the browser hours later. With a new chat on screen the request waits
  until that chat has its own folder (`prepareChatDraftDirectory`), since its
  side panel moves there and a tab opened before would stay in the Chats
  root's panel, out of sight. An address that is no issue, pull request or tracker item, or whose
  host is neither the provider's own nor a connected account's instance, is
  dropped, since a route or a phone link can be crafted: the providers' path
  patterns alone match a pull request path on any host.
- A PR's review threads read as the comment that opened them with the
  replies under it (`ReferenceCommentItem.thread`); a reply is not an entry of
  its own. A resolved thread folds to one line ("Resolved · N replies") and
  opens on click; resolving folds it, reopening unfolds it. A thread the
  provider marks outdated keeps its place and shows an `Outdated` marker. When
  the detail says its thread read failed (`threadsUnavailable`), Activity
  shows what did arrive (conversation, commits) with a note that threads are
  unavailable, drops any Resolved/Unresolved filter picked before and hides
  the filter, and never reads the gap as "No comments yet". An outdated
  inline thread comes without a line; the diff's whole-file card leaves it
  out, since it was written on a line, and Activity keeps it. On the board
  (`threadActions`, `sourceBoard/threadActions.ts`) a thread can be answered
  and resolved or reopened, as far as the host says this account may: the provider's
  `reviewThreads` flags gate each action, and a list-backed thread's own
  `canReply`/`canResolve` hides it only when false. Left out (GitLab's
  permission read failed or ran past its first 100 discussions) the action
  shows and the host's refusal explains a write it does not allow. A
  provider with `features.startThread` (GitLab) also starts a thread on a
  change request from the reply box; GitHub threads start only from a line in a
  review, so GitHub has no such button.
- The issue or PR preview, on the board and in a Tracker tab, the checked-out
  branch's own tab included, has a refresh button beside the host link
  (`onRefresh`). It reads the shown item alone
  again: the server forgets its short-lived answers about that item
  (`sourceControl.refreshProviderReads(context, { item })`,
  `POST <provider>/read-cache/refresh?scope=item`) and reads that item's
  followed state now; the app forgets that PR's listed checks; then the
  item's detail is read again. Other items, lists and followed state are left
  alone, so a change made on the host's own site shows without waiting out
  the cache and without a read of everything else. The branch's tab also asks
  the branch's PR status again, since it reads state, head and checks there.
  A tracker item's preview has the same button: the server forgets what it
  read about that identifier (`trackers.refreshItemReads`,
  `scope=item&identifier=`), then the detail is read again. The preview's
  header and the board's state pill show the detail once it is ready, since
  the listed row is the older read.
- A tracker body or comment written with collapsible sections (`+++ Title`,
  the body, a closing `+++`) shows each as a closed `<details>` with that
  title (`trackerCollapsibles.ts`). Lines in code blocks and a section that
  never closes stay as written.
- Every item preview, repository and tracker alike, has a copy-link button
  just before the host link (`useCopyReferenceLink`); a toast confirms the
  copy. The session panel's linked rows use the same hook.
- The board's list has a refresh button of its own after the filter. It reads
  what is listed again (`{ lists: true }`, `scope=lists`; a tracker's
  `trackers.refreshListReads(provider)`), with the checks of the listed PRs, so an item
  just opened on the host appears. VS Code has no board and answers the call
  as unsupported.
- The side panel and its rail stay beside the board. A board under 960 px
  wide shows the kinds by icon and drops the list column: a trigger left of the search names the previewed
  item (`#12`, `!12`, `ENG-7`) and opens the list as a dropdown over the
  preview; typing in the search opens it too, and picking a row, Enter or
  Escape closes it. The search then takes a row of its own.
- `toggle_source_board` (`mod+k b`) opens and closes the board; the command
  palette lists it too.
- Actions: start in a worktree (New Worktree opens with the item chosen,
  `initialSelection`), a new session in the project with the item attached,
  and for a PR its Changes (`usePullRequestSelectionStore.requestDiff` hands the
  PR to the diff view's PR scope, keyed by the folder the PR is read through), Walkthrough, Merge (one split button named
  after the remembered method, the arrow picks another; asks first) and Ready
  for review, and Close or Reopen for an issue or a PR that is not merged, in
  the menu of the preview's state pill (no confirmation: both are reversible). Changes and Walkthrough open
  in the panel beside the chat on screen and read the PR through the folder the
  app shows when it belongs to the project, else through the project's root,
  without the app moving there; only with no chat on screen does a draft of the
  project open first. The phone offers Changes only, in the project's draft when
  the app shows another: it closes the board and
  opens the workspace drawer's Git tab, whose PR mode takes the request
  (keyed by the normalized folder) the way the desktop diff view does.
- Labels and reviewers (`SourceBoardMetaEditors`, `SourceBoardChoicePicker`):
  the preview's Labels row (shown empty too) and an open PR's Reviewers row
  get a pencil that opens a searchable checklist, read when it opens. The new
  set is sent once, when the popup closes, so several clicks are one change.
  A label write also names what was ticked and unticked, and GitHub changes
  only those, so labels someone else added meanwhile stay;
  a PR's author is not offered as its reviewer unless the provider has
  `features.authorCanReview` (GitLab).
- Assignees (`SourceBoardAssignees`, the same picker, a bottom sheet on the
  phone; the pencil stays busy until the detail is read back): an issue's row names its
  current assignees and offers the pencil once the descriptor publishes
  `features.issueAssignees`, the project answered who can be assigned, and the
  item's detail has answered without saying `writeAccess: false`; before that
  read the row shows a spinner instead of the pencil, and a host that never
  reports `writeAccess` keeps it once the read lands. That read uses `role: 'assignee'`,
  so an owner-only repository still offers its owner; reviewers keep the
  default role. A detail whose issue read failed carries no `assignees`: the
  set is unknown, so the row is left out and cannot be written. An empty candidate list still opens the picker with its empty
  message, a failed candidate read keeps the pencil and shows the failure
  there, and a host that does not support the read
  (`SOURCE_CONTROL_CAPABILITY_UNSUPPORTED`) leaves the row read-only.
- Reply (`SourceBoardReply`, every repository item): below the activity a
  comment box; on an open PR also Approve and Request changes (needs text),
  for the head commit the preview shows. A discussion's box waits for the
  detail read and only an explicit `discussion.canComment: false` hides it; a
  host that never answers `canComment` keeps the box once the read lands. The
  box is keyed by the item, so a
  draft never moves to another one, and keeps its text until the host has it.
  After a write, and after a refused review (usually a push since the
  preview was read), the item's detail is read again (`ensure(..., { force })`
  after any read already running) and the list refreshes.
- Attach (`sourceBoard/pullAttachments.ts`): a comment (on hover), all the
  comments shown (from the Activity heading) and, in the checks dialog, the
  failed runs with their steps and annotations are pinned above the composer
  as inline drafts (`pr-comment`, `pr-check`), the way the PR panel always
  did. They go to the session in view or a new session's draft; with neither
  open, a toast says so.
- The Tracker's branch tab (`views/git/BranchPullRequestPreview.tsx`) shows the checked-out
  branch's open PR with this same preview: no new-session or worktree actions,
  since the branch is already here, except New branch on top, which starts the
  next layer of a stack in a worktree of its own. Its item tabs (`views/TrackerItemView.tsx`)
  show any issue, PR or tracker item the same way, also without them: starting
  work happens on the board and in New Worktree. `PullRequestSection` keeps the create form
  and the merged/closed state. The form is one row of branch → base (picked in
  place), the title (a one-commit branch is titled by that commit until edited),
  the description with Generate on it (its arrow adds notes only the generator
  reads), and a split Create button whose arrow picks a draft, remembered. The
  host makes the PR from what the remote has, so an unpublished or ahead branch
  is pushed first through the Git view's own publish path (`useBranchPush`) and
  the button says so. The PR comes from the branch status; on a provider with
  `features.referenceSearch` `#N` is also looked up for its labels and comment
  count, which the status does not carry.

## Two label sections in one filter panel

`referenceFilterPanel.tsx` draws the label section by where its choices come
from. A `provider` section (the board and the picker dialog) reads the
repository's labels when the panel opens and shows them at once, in a list
capped at 12 rem. A `labels` section (the pull request pickers, see
`components/views/DOCUMENTATION.md`) takes the labels of the rows already
loaded and reads nothing. It starts as one collapsed row with the chosen labels
as chips, because those pickers are small, and opens a list capped at seven
rows (14 rem, 19.25 rem on touch).

## A remembered saved filter waits for the list

The filter menu narrows a tracker board by a saved filter the provider declares.
The choice is remembered per runtime, tracker and signed-in account in
`trackerFilterMemory`, apart from the read that lists the filters; Status, People
and Priority stay remembered per tracker only, shared across runtimes and
accounts. `useTrackerSavedFilters` therefore reports whether that
read has settled: while it is loading or has failed, `normalizedTrackerFilter`
keeps the remembered id instead of reading the empty list as "no such filter".
The first `items.list` already carries the id, so a remembered choice never
starts with an unfiltered read after an account or runtime switch, and only a
settled list drops an id the provider no longer offers. Until the name is read,
the trigger and the menu group fall back to the group label, so an applied
scope is never drawn as no filter at all. Refresh clears the cached lists, and
a read started before it answers only its own caller: the value cache writes an
answer only while that read is still the key's current one, so a stale empty
list cannot drop the remembered id.
