# Source board

## Ownership

This module owns the desktop board, the phone board page, their project and repository scope, item focus, and the actions offered for the previewed item. The neighbouring `references` module owns shared lists, previews, caches, and live item status. Runtime source-control and tracker APIs own host reads and writes; the Git screen owns its separate repository selection.

## Invariants

- The board remembers its own project and repository. Browsing a different scope leaves the app's current project and Git selection unchanged; opening work or Changes can move the app.
- An established repository root remains readable during nested discovery and is the default choice. Submodules and nested checkouts remain selectable beside it. All-repository listing is available only under a root that is not a repository and on a runtime that supports it, avoiding duplicate root items.
- Pending discovery, failed discovery, and pending tracker status remain distinct from an authoritative empty result. A chosen tracker waits for its status before falling back, preventing a flash of the repository tab. Only connected trackers get tabs, and project pickers remain reachable on loading and no-source screens.
- Across-repository results retain their originating folder for reads and writes. The list discloses omitted repositories and their reasons, naming the affected provider or the provider the search asked, so partial results cannot appear complete.
- Link resolution prefers a matching origin over another matching remote. A possible origin still loading delays fallback to a fork's upstream; failed remote reads and pending reads remain distinguishable.
- A focused repository link searches the project's candidate repositories, including submodules under an established root. Pending focus survives discovery and source remounts; when focus selects all repositories, that choice is remembered.
- A focus request resolves its item separately from the list search, preserving the user's search. Only the matching result gets previewed and followed. Each request is consumed once, so a previous result cannot satisfy a newer request or reopen after the user moves on.
- A linked repository item outside the project's ownership is read only through a matching host account. Its read context never becomes a mutation context. A project without a repository or a remote still shows the repository tab for an opened link. A linked item can still be attached to the composer.
- Changes and Walkthrough use the item's repository and key requests by the folder that reads it. Nested repositories override the view's repository without altering the Git selection. Both links use the selected revision and are absent when the host cannot serve diffs.
- On the phone, Changes reads through the folder the app shows and uses its normalized request key. A PR in a sibling repository opens through the project's root with a repository override; another project's PR opens a project draft first. The phone offers no Walkthrough side panel.
- Attachment actions place chips on the current composer's draft without sending a message. A new-session draft opens before receiving its chips. A tracker item's starting project follows its container mapping, then the mapping default, then the board's project, with a user override available.
- A worktree requires the project itself to be a repository. Stacking requires a branch in the PR's own repository; a fork branch or revision-only head cannot supply that branch.
- Every user action gets a fresh idempotency key. Retries of that action reuse its key, while a separate click gets a new key.
- Change-request edits and verdicts name the head shown in the preview, allowing a push since that read to refuse the write. Votes use the latest revision SHA from the same context as the vote labels, because a listed item's head can lag an upload. Older revisions expose no vote action, and labels the account cannot vote on are omitted.
- Reply text remains until the host accepts it. A successful verdict with a failed text post keeps the text available to retry. Drafts are keyed by item so text cannot carry into another item's reply. The comment box is the shared Markdown editor (`ReferenceMarkdownEditor`) in a text field's box, so it is written at the type its comment renders at and still reads as a field; Escape leaves the text in place because the box itself has nothing to close.
- Successful mutations refresh the item and list. Refused reviews and thread writes refresh too, because the refusal can mean the host changed since the preview was read. Locked discussions accept comments only from viewers allowed to update them.
- Submission requirements hold Submit until read and while unsatisfied, unevaluated, unreadable, or rejected by the host's mergeability result. Unknown merge methods are omitted so a newer server cannot break this client's actions; the remembered method applies only while allowed here.
- Landing counts include only open layers below the selected change, bottom first. A numbered GitHub stack lands its lower layers together, and submit lands a change-based relation chain; a GitLab branch chain merges one request at a time.
- Label and reviewer pickers preserve selected entries outside the host's listed page. Reviewers cannot be edited until detail establishes the current set. Selection uses the choice's original id because the command list trims the value it returns.
- Tracker mappings are scoped to tracker and account while the board is open. Workflow states follow category order, then position and name. Tracker product names remain untranslated.

## Decisions

### Why keep the desktop board mounted and not remount on every open

Keeping the board mounted preserves selection, search, scroll positions, and an unfinished reply. Hidden boards stop following listed items; reopening restores search focus.

### Why revalidate on return and not rely only on live item status

Live status updates existing items, while revalidation also finds items that join or leave a list after host or agent activity. While visible, the board revalidates stale reads on opening, window return, and source-control activity; explicit refresh bypasses short-lived host answers for the preview or list and its checks.

### Why fall back to the browser only for newly opened Tracker tabs

A click-opened tab can fall back until it first displays its item. Restored tabs and tabs that already loaded report later failures in place, preventing an unsolicited browser opening; unsupported links or surfaces and missing runtimes use the browser directly, as do Cmd or Ctrl clicks.

### Why ask extensions' link claims before the browser and not only in messages

A link the board cannot show reaches the browser only after an extension's `open` claim (`contributes.links`) had its chance through `runGuestLink`, the chat's own route, so a link an extension claims opens it the same way from a message, a reference chip, Work status's Context sources or the sidebar. Only extensions allowed where the link belongs claim: a chat column selects by its own machine and folder scope for both message links and chips, so a pinned chat limits claims by its own folder even when the window behind it shows another and an open draft elsewhere does not widen it, while board and sidebar links use the screen's project. A rail panel opens beside the chat on screen, as the board's tab does, in the visible window's folder and never under the row's or chat column's own directory, whose panel may not be on screen, and only when the window's scope allows that extension to show; otherwise a clicked link keeps its normal opening and leaves no waiting item. An attach identifier still makes its chip in its chat column, and a dialog extension opens independently of the visible window's scope. `useOpenTrackerItem` says where the link went, so Work status on the phone stays open when the extension's panel is a tab of its own drawer. An `attach` claim keeps the browser: its composer chip would land in whichever composer is mounted, which need not be the row's session. The app's own readers still win, a Cmd or Ctrl click still opens the browser, and Shift or Alt skips the claim as it does in a message.

### Why put error boundaries inside the board and not around the whole phone page

The desktop overlay contains its own recovery screen. The phone header stays outside the failing content because its close button is the way to leave the page on iOS.

### Why load check details on demand and not for every listed PR

Lists need totals, while individual runs, steps, and annotations are read for the opened PR. The dialog shares the PR panel's cache, refreshes on every open, and polls while checks run, so either view supplies the other's cached details.

### Why commit picker selections on close and not after each click

The host receives one replacement set for a group of label, reviewer or assignee choices. This keeps several clicks within a single edit. Only the user's own picks are applied to the set the host last answered, so a refresh landing while the picker is open is never undone; the assignee pencil stays busy until the saved set is read back. The assignee pencil appears only when the descriptor publishes `features.issueAssignees` and the item's detail has answered; once it has, only an explicit `writeAccess: false` hides it. A single choice (a change request's base branch) is committed as it is picked and closes the popup, since there is no set to review.

### Why a permission-gated control waits for the item read

A control that a host's permission answer governs is not offered before that answer arrives. The item's detail read is that answer: an unread detail keeps the control out, because offering it first and taking it back when the read denies it flashes. Once the read lands, only an explicit `false` hides the control, and a read that fails keeps every control as it was before the read existed, since a failed read denies nothing: Gitea, Forgejo and Gerrit never report `writeAccess` at all (`packages/web/server/lib/gitea` and `gerrit` set it nowhere; GitHub grades it from `viewerPermission` in `github/viewer-access.ts` and GitLab from `gitlabAccessAtLevel` in `gitlab/item-writes.ts`), and an absent answer is not a denial. `canChangeReferenceState` (`referencePickerItems.ts`) answers nothing before the read, then keeps the state menu for an issue or change request that grades neither field and for one its author may change (see below). A discussion answers through its own close and reopen permissions, and a read that carries none keeps the menu. The discussion reply box waits for the read before `canComment` is consulted (a read that fails keeps it, and retrying that read keeps a box already shown, so a failed or retried refresh never unmounts a reply being typed), and `writeAccess: false` alone hides the assignee editor's pencil.

Branch controls wait on their own `branchWriteAccess`, separate from `writeAccess` because the roles differ: GitHub's Triage and GitLab's Planner may edit an item's labels or assignees but cannot write its branches. The base pencil and the footer's Update branch and Rebase controls stay hidden while the item's detail is unread, and after the read, or when it fails, only an explicit `branchWriteAccess: false` hides them (`branchWriteAllowed` in `references/referenceControls.ts`). A read that leaves the flag out keeps them: GitHub leaves `viewerPermission` unset for a non-collaborator, so a pull request's author on a fork can still update their own branch, and an extension's `changeRequestContext` may carry the flag or leave it out, so a host that declares branch writes without grading the viewer keeps them. A base change refreshes the item's detail and the list it was read from, and a live read patches the base only when it is newer than the list read. Rebase asks for confirmation, naming the base it rewrites onto, because it rewrites history and force-pushes; Update branch writes no history and does not ask.

### Why merging past branch rules sits in the merge menu and not beside Merge

Merge follows the branch rules for everyone. People GitHub lets bypass them get a separate item at the end of the merge method menu, or in a More menu beside Cancel while auto-merge waits, so the rare action stays findable without a second button inviting a click. It uses the chosen merge method and always asks first, naming the pull request, the target branch and what is skipped. `mergeBypass.ts` offers it only when the item's read carries `pull.mergeBypass` for the commit shown, and withdraws it when newer live state shows another head, a conflict, a draft, a queued pull request, or one a normal merge would now land. Unlike the branch controls, an unread or failed read keeps it out: an unknown permission is never offered. A pull request already in the merge queue has to leave it first (Cancel), because GitHub answers a merge of a queued pull request with its place in the queue.

### Why one write slot per change request and not a busy state per control

The base pencil sits on the `Branch` row and Merge, Update branch and Rebase sit in the footer, in different components, so separate busy states let a merge start while a base change was still in flight. `changeRequestWrites.ts` keeps one slot per change request (by URL) that every one of them claims: a click while it is held does nothing, a confirmation holds it (`confirm`) so nothing starts behind the dialog, and each write releases it only after its refresh has read the result back, so Merge stays disabled until the new base is shown. Each write also names the base and head it showed in its target, so the host refuses a change request that was retargeted or pushed elsewhere since, even when only the base moved.

### Why the close reasons need `issueCloseReasonWrite` and not `issueCloseReason`

An extension or an older server can publish `issueCloseReason` while its close route drops the reason, so the issue would close with another one. Only GitHub publishes the write, and its three close reasons — completed, not planned and duplicate — match the three a discussion offers; everywhere else the menu keeps the single Close.

### Why a denied viewer keeps Close unless the host also refuses edits

Repository write access says nothing about the item's author, who may close, reopen and change the draft state of their own item. `writeAccess: false` alone hides the close reasons and the assignee editor. The menu goes away, leaving a plain state pill, only when the detail also answers `viewerCanUpdate: false` (`canChangeReferenceState`).

### Why use phone bottom sheets and not scope popups

A popup cannot scroll far enough for a long project or repository list on the phone. Tracker accounts share the container menu because accounts are few and switched rarely. Boards and sprints sit under their parent in that menu, indented by `containerTree.ts`, because a flat list gave no clue which board belonged to which project.

### Why collapse the narrow list and not squeeze the preview

A narrow board puts the list in a dropdown and gives search its own row. Column sizing caps the remembered width at 60 percent and bounds its minimum by half the available board; the repository picker can truncate, and the fixed-width kind switch precedes variable-width scope names so changing scope cannot shift it.

### Why share the phone scroller and not preserve the preview's offset

The list and preview occupy the same phone page. Returning restores the list's offset, while each newly opened preview starts at the top.
