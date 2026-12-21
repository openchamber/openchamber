# Pages

## Ownership

This module owns the Pages inbox, both viewers, the author's chat card and the recipient's page references. It builds the shared document with the renderer from `share-document/`. The server keeps the group, links, PINs, openings and answers in `packages/web/server/lib/share-pages`. `lib/share-pages/answer.ts` and `TimelineNotice` own the answer's timeline row.

## Invariants

- Sent can prepare a page without mounting the chat. It looks up the completed shared render call in the source session's paginated history and uses that session's directory for image grants. A missing call offers a retry and never uploads a blank page. Messages and plans use the group's saved content.
- Stop waiting leaves the expired recipient in history and removes the action. A new link starts a new wait.
- The card reads the group from the server (`GET /api/openchamber/sessions/:sessionId/share-pages/:callId`), never from the call: the agent's result carries no links or PINs. It reads again on every `openchamber:share-page` event for the call and after the event stream reconnects; a failed read keeps the group already shown, and a 404 says the page is gone.
- While the group's `documentState` is `preparing`, the card builds the document once per call on this client and posts it; a failure shows the error and a retry. A 409 (another client posted first, or the share expired meanwhile) is not an error: the card reads the group. A recipient whose upload failed retries without a document, since the server reuses the copy it holds.
- "Open" shows the server's own copy in the app's sandboxed frame, never the relay link, so the author's look is not an opening. The frame plays the viewer: it says whether the page takes an answer and turns every Send down with a note that answers come from the links.
- A shared `html` page always scrolls at its root (`SHARE_PAGE_CSS` in `shareDocument.ts` forces `overflow-y` on html and body with `!important`). In the chat the frame grows with its page, so an agent's `html,body{height:100%;overflow:hidden}` looks fine there and froze the recipient's page on its first screen. Only overflow is forced: the page's own heights stay, so a layout centered on the screen keeps its place and inner scrollers still scroll.
- The questions come from the page's own fields (label, else the card's title, else the field's name); an `html` page shows the agent's one-line `share.summary`.
- The author opens the same sent viewer from the card and the inbox. The Recipients tab shares the card's delivery controls, including the switch from account delivery to a PIN link. Copy link and Copy PIN apply only to open links. The Answers tab compares replies by question and recipient, using field names when the page has no structured question labels. Read only the renderer's inert JSON for those labels. Parsing arbitrary preview markup can load resources outside the sandbox. The delivery status says whether the answer reached the source chat.
- Pages stays available even with no rows on supported runtimes. Its active list groups received and sent pages under Needs you, Waiting for others and Recent. A draft, failed send or delivery decision belongs in Needs you. Rows name the reason there because phones lack hover. Only delivery failures use red. Rows hide the default relay host and show other hosts.
- The sent feed reads `/share-pages/sent` on startup, change and reconnect. The list needs neither document bodies nor link secrets. Archive and Restore change visibility only after a successful write. Archiving keeps links and delivery active. Archived account pages leave the badge and Overview's pending set.
- Back preserves filter, search and archive view in memory. Desktop scroll memory uses `shared-pages:<runtime>`. Archive or Restore and, for sent pages, Open chat stay in the viewer's action row even during PIN entry or a failed load. The row measures its translated buttons at full width even when compact so resizing or changing language can restore all labels together.
- Adding a link starts registration as soon as the input contains a valid link on a reported relay. The server reuses the same record on duplicate registration. Adding an archived page restores it. A labelled PIN goes to the same single-use prompt as a chat paste.
- A message (`kind: message`) waits as a draft: the card shows its text in an editable field above the recipients and a Send under them, and nothing is uploaded while any recipient is `draft`. Send posts the edited text (`POST .../send`); the card then builds the document from the group's `message`, never from the agent's call, and the text turns read-only. A plan (`kind: plan`) lists its steps by number and title, each detail folded. Both are drawn by the shared document's renderer (`share-document/AuthoredSharePage.tsx`).
- VS Code has no OpenChamber server to keep links, so the card there says sharing is unavailable instead of reading.
- In enterprise mode without a relay the policy allows, every share route answers 403 `enterprise_mode`. On that answer, from the group read or any action, the card drops the group and shows the page as an ordinary render with one muted line that the organization's policy turns sharing off ("Sharing is off now" when the server says a relay acknowledged a share of the group; "wasn't sent to anyone" otherwise): no links, PINs or preview. Any other failure keeps the group already shown. The policy store cannot tell whether a pinned relay keeps sharing on (the relay address stays on the server), so a change of `useEnterpriseMode` only makes the card read the group again, and the server's answer decides.
- Group and received-page reads apply only their newest response. Accepting an action's response or a policy refusal invalidates pending reads so an older response cannot overwrite it. The initial read covers the stream's first ready event; reconnects read again to recover changes missed while disconnected.

## Received pages

`received/` is the other end: a page someone else shared, opened in the recipient's app, so their own agent can explain it before they answer. The server keeps the link's key and makes every relay call (`packages/web/server/lib/share-pages`, *Receiving side*); this side knows a page by its `receivedId`.

- Paste intercepts a recognized link and labelled PIN before editor history. Only registration receives the keyed link. Plain text paths, including VS Code and the text-only side question, strip secrets. Removing the chip removes the reference. Send and queue require a prepared page.
- The chip popover checks the page status first. Only an unopened, available page needs the single numeric one-time-code input. A combined paste tries its PIN once. Rejection clears the field, a network failure offers Retry and success returns focus to the composer.
- `pageText.ts` wraps the source or readable document as another person's content. Only the recipient can submit an answer.
- Chips persist with their draft (`composer/sharedPageChipDrafts.ts`): `receivedId`, host and title only; the agent's copy is rebuilt from the server when the chip mounts. All windows of the app save them under one key, so a save keeps what is stored for every draft this window did not change, and a second window's save cannot erase the first one's chips. Chips are not followed live: another window's chip shows after a reload.
- The sent pill uses the saved title or host, with no document fetch. It opens the received viewer in a panel tab or full screen on the phone. A legacy reference with no local id remains disabled.
- The page runs two frames down (`receivedPageDocument.ts`): a small shell loaded as a `data:` URL, unsandboxed, holding only our script, whose policy allows no frame navigation and no requests, and inside it the page, sandboxed, with the relay viewer's no-network policy as the first element of its head; the app hands the page to the shell in its first message. Chromium blocks a page's `location.replace` only through its embedder's `frame-src`, and only while that embedder is not sandboxed. The shell forwards only protocol messages, rebuilt from their known fields, and passes an answer up only while it holds transient activation that began after the page showed (it polls and arms once the activation reads inactive). Being cross-origin to the app, it is activated only by a gesture in itself or the page: an app-origin shell was active whenever the user clicked Open or typed in the composer, so a page posting on load or polling got through. After a real click in the page, its scripts can still answer for the few seconds that activation lasts, as in the relay's viewer.
- A summary never names a lone button that only sends the fields (`pageAnswerNamesButton`): "Send · send" said nothing, in the chat, the recipient's tab and the author's card.
- The received-pages feed is shared by all readers and scoped to the runtime and enterprise policy. A scope change resets it to unread, represented by `null`; ordinary read failures retain the last successful list, and a policy refusal clears it. The first stream connection retries an unsuccessful initial read so a server that becomes available can populate the list.
- The feed also projects account pages that can still take an answer. Overview's Needs you rows and the Shared pages badges use this same set. The known expiry deadline drops a wait even when expiry itself sends no event; the timer never requests data.
- Pending registrations belong to the draft reference through a WeakMap. A failed registration tells the user to paste again because the keyed link is gone.
- All content inside the agent's shared-page envelope, including summaries and answer text, escapes closing envelope tags. The page's link, key and PIN stay out of the agent's copy.
- The received document uses the relay viewer's page policy. That policy is the first element of the parsed head, ahead of every script, including markup supplied before `<html>`. A saved answer follows the policy and precedes the page's scripts so `openchamber.answer` is available at startup.
- The shell enforces the answer's user gesture independently because the page's scripts are untrusted. When the activation API is unavailable, the shell marks the answer unverified and the app requires confirmation before sending it.
- The shell accepts its document only once per load. Each reload receives the latest saved answer inline, including a theme-triggered reload; answers received while the shell stays loaded travel through `init` without replacing the document. A saved or successfully submitted answer prevents another submission.
- Received-page text uses the source when present and falls back to the document for pages without a source. Its effect key tracks the page id, title, answer timestamp and status so repeated reads of unchanged state do not rebuild the text.
- An account page opens without a PIN and shows its sender. A changed sender root shows a warning in the panel and the list.
- An account page's answer is signed by this device, so the frame's submit is only a draft there: the host shows what it will sign, built from the frame's `data` and never from its summary alone (`received/answerReview.ts`), in the person's terms: a message's whole reply, a plan's commented steps by number and title (or "Plan looks good" with none), a `ui` page's questions with their answers and notes, read from the page's own program (`sharePageForm` in `questions.ts`, loaded on demand), and any other page's summary. A form's review shows the selected author-defined Button as an action, even when the form also has fields. The generated Send has no action row. The exact payload, every field of the signed `data` and the summary that goes along, sits under a folded "Technical details", strings quoted and other values as typed literals, nested values as JSON. The payload is normalized once and every view is built from that copy; a summary or data past the limits shows the reason and Send answer stays off. For a message or plan the host rebuilds both the data and the summary from what it shows, so the frame's own summary and extra fields never reach the signature. The app's own "Send answer" signs exactly that, and "Edit" goes back. Edit hands the submit back to the page as not sent. A link page keeps the shell's activation check and the confirmation for unverified answers.
- Ask agent adds the page once to the current composer, preserving selected text. With no chat it opens a draft. A detached panel passes only page identity, host, title and opened state to the owner for insertion. Open chat also goes to the owner, which holds the transcript. Answer focuses the form through the frame shell without submitting. Your answer reveals the saved reply.
- On the phone the received list includes device account pages (`lib/account/DOCUMENTATION.md`). `openchamber://pages` opens them even with no server connected. The offline viewer omits Ask agent.
- A new account page that arrives after the received list was first read raises an in-app notice (`hooks/useAccountPageNotices.ts`) whose Open shows the page; the phone gets the page push instead, which opens `openchamber://pages`.
- Six visible PIN boxes read left to right in every language. One native input handles editing and one-time-code autofill. The sixth digit submits once. Enter stays in the field so it cannot send the enclosing composer.

## Decisions

### Why Add stays open outside the field

People switch apps or click elsewhere to copy the link and PIN separately. The nonmodal popover keeps both steps anchored to the plus and leaves the rest of the app usable. Close, Escape and opening the page unmount the form, so a late reply cannot act on a new invitation.

The positioner observes the keyboard inset surface because the native keyboard can resize it without resizing the window or trigger. A plain dialog inside the positioner lets Tab leave the form. `Popover.Popup` would cycle focus back inside when the form cancels dismissal on blur.

### Why sent tabs have a prefix

Persisted received tabs use the bare received id. `sent:<encoded sessionId>:<encoded callId>` keeps those tabs readable and separates the two parts even when an id contains a colon.

### Why submitted text carries an opaque marker

`[Page xxxxxxxx]` in the text and matching context preserves placement across chat renderers and edits without exposing a share URL. Only a matching payload identifies a pill. Older messages have no position, so the pill stays at the context part. A marker inside a Markdown literal requires plain rendering to keep the pill visible.

### Why the card shows a summary and not the page

A shared page can run to about an A4 page of context; drawn in full in the
card it would push the conversation away. The card lists the title, the
recipients and the questions, and Open shows the whole page on demand.

### Why the author sends the link and not the agent

How a link reaches a person is up to the user, so the agent never gets the
link or PIN and does not send them through Slack, Telegram or other tools.
Accounts with in-app notifications are the planned replacement for this step.

### Why a received page opens in the app and not in the browser panel

The browser panel can open a share link, but it would ask for the PIN a
second time, show a page cut off from the card and the agent, and keep
another copy of the key in browser history. A tool the agent calls with a PIN
card was rejected too: it costs an extra turn and asks for the PIN later than
the moment the recipient has it. Drawing the whole page inline in the chat
pushes the conversation away, as on the author's side.

### Why the recipient's agent never fills in the answer

An approval depends on the answer being the person's own. The agent may
suggest an answer; only the page's own Send, pressed by the recipient, posts
it.

### Why an account page's answer is confirmed outside the frame

A link answer is sealed with the link's key, which anyone holding link and PIN has, so a script in the page answering on a click proves nothing more than the page. An account answer is signed by this device and the sender's agent reads it as verified. A page script that submits on any click would make the signature say the person agreed to something they never read, so consent is the app's own button, outside the page.

### Why cancel is in a menu

A row with three worded buttons wrapped at the chat's narrow widths, and cancelling is rare and destructive. Copy link and Copy PIN are the everyday actions, so they stay visible; Cancel goes last in a `more` menu with a confirmation.

### Why a shared page's chip is kept across reloads when other chips are not

An issue or PR chip leaves its link in the text, so a reload can read it again. A share link leaves the text the moment it lands, to keep its key out of drafts, so the chip is all the draft has of the page; it keeps only the server's id for it, never the content.

### Why the answer's row is titled by its summary

The answer arrives as a synthetic message like a workflow report, whose body starts with a note telling the agent the data comes from someone else. That note means nothing to the author, so the row reads "Yulia answered: <summary>" and opens to the data the page sent; the card above names the page.

### Why shared documents carry default themes and not the author's settings

The relay viewer has no network access to app assets, so each document includes its styles, inlined local images and, for a `ui` page, its renderer. Recipients view it outside the app with default sizes and system fonts; their system selects the default light or dark theme, while an in-app frame supplies its current color scheme.

### Why the renderer loads from the app and not the runtime server

The renderer bundle belongs to the app's assets. A phone can run its own bundle while connected to a remote server, so `fetchBypassingRuntimeBridge` reads it from the app's location; successful reads are cached and failed reads allow another attempt.

### Why questions load on demand and not with the chat

Question extraction depends on the UI block language parser. Loading it on demand keeps that parser out of the chat's initial load.

### Why questions use a separate dot and not a list marker

A list marker follows the item's text direction and can disappear for a question in another script. A separate dot preserves the marker while the question selects its own direction.

### Why remaining days round and not floor

Rounding preserves the advertised duration for a newly created multi-day link; flooring immediately makes a 4-day link read as 3 days. Remaining time displays whole minutes at its finest, so the clock updates once per minute.

### Why images load during upload and not while the card rests

Local images become data URLs only when a document needs uploading. Keeping image preparation inside that mounted upload path avoids image reads for a card already served by the server's document.
