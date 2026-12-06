# Shared page card

## Ownership

What the author sees of a page the agent shared with other people (`openchamber_render` with `share`): the card drawn in place of the call (`SharedPageCard.tsx`), the document it builds for the recipients (`shareDocument.ts`, with the `ui` renderer from `share-document/`), and the questions it lists (`questions.ts`). The server keeps the group, the links, PINs, openings and answers (`packages/web/server/lib/share-pages`); the answer's row in the timeline is `lib/share-pages/answer.ts` and `TimelineNotice`.

## Invariants

- The card reads the group from the server (`GET /api/openchamber/sessions/:sessionId/share-pages/:callId`), never from the call: the agent's result carries no links or PINs. It reads again on every `openchamber:share-page` event for the call and after the event stream reconnects; a failed read keeps the group already shown, and a 404 says the page is gone.
- While the group's `documentState` is `preparing`, the card builds the document once per call on this client and posts it; a failure shows the error and a retry. A 409 (another client posted first, or the share expired meanwhile) is not an error: the card reads the group. A recipient whose upload failed retries without a document, since the server reuses the copy it holds.
- "Open" shows the server's own copy in the app's sandboxed frame, never the relay link, so the author's look is not an opening. The frame plays the viewer: it says whether the page takes an answer and turns every Send down with a note that answers come from the links.
- A shared `html` page always scrolls at its root (`SHARE_PAGE_CSS` in `shareDocument.ts` forces `overflow-y` on html and body with `!important`). In the chat the frame grows with its page, so an agent's `html,body{height:100%;overflow:hidden}` looks fine there and froze the recipient's page on its first screen. Only overflow is forced: the page's own heights stay, so a layout centered on the screen keeps its place and inner scrollers still scroll.
- The questions come from the page's own fields (label, else the card's title, else the field's name); an `html` page shows the agent's one-line `share.summary`.
- Each recipient row (`RecipientRow.tsx`, shared by the card and the waiting list) says where the link stands (preparing, not opened, opened at, answered at, locked, expired, cancelled, failed) and the time left on that person's own link while it is open. Copy link and Copy PIN show only for an open link. The row's menu holds Make a new link (open, locked, expired or failed, once the document is ready; it asks first only while the old link still works) and Cancel (asks first).
- The waiting list (`WaitingAnswersList.tsx`, fed by `waitingAnswersStore.ts`) heads the `pages` surface: every page the agents shared that still waits for someone's answer, or for the author's own choice about a recipient (a first contact or changed keys, also on a page that takes no answer), across all sessions of this server, one tile per page with Open chat and a row per person. It reads `GET /api/openchamber/share-pages/waiting` again on every `openchamber:share-page` event and on reconnect, and keeps the rail's `pages` icon shown while it has anything (`sharedPagesShown.ts`). An expired link there also offers Stop waiting. Each recipient carries a `delivery` kind so pages sent to a person's account can join the same list.
- A recipient named by email gets the page in their OpenChamber account (`delivery: account`). The row shows the label, the email and an `OpenChamber` badge instead of Copy link and Copy PIN, and reads its status in words (sending, delivered, opened, answered, withdrawn). While the server holds it in `confirm` or `no-account` the row says "Waiting for you" and shows `ContactChoice` inline: the safety code to compare (both codes, the old one struck through, when the keys changed), Codes match, Scan code (phone only, same check as on the received page), Send without comparing (first contact only) and Send a link instead. A choice names the `accountId` and `root` the code was shown for, so a code that changed meanwhile answers 409 `safety_code_changed`; the card then reads the group again and says so above the new code. An unconfirmed contact keeps a quiet "not compared" badge after the send. Under it a "Compare safety code" disclosure shows the code of the contact the page was sealed for (`contactCode`, only for a share the relay took), with its QR on a computer and Scan on the phone, and Codes match posts `compared` for that account and root. When their keys changed since (`superseded`, or a 409 `safety_code_changed`) the row says so and offers no action; when account pages are off (`blocked`, or a 403 from the compare) the row shows nothing and the rest of the card stays. The waiting list draws the same row.
- Several cards of one session that wait on the same person's first contact (`confirm` with reason `first-contact`, the same `accountId` and `root`) share one check (`contactBundleRole.ts`, `ContactBundle.tsx`): the card sent first shows "First pages to {label}. Compare their safety code once to send these", the titles with a checkbox each (all checked), the code, and Codes match, Scan code, Send without comparing and Send a link instead for the checked ones; the other cards say "Waiting on the check above", which scrolls to it. The members come from the waiting list's feed, so every card agrees on them without talking to the others. Codes match and Send without comparing post one choice for all checked pages (`also` on the contact route), which the server checks as a whole before applying any; Send a link instead goes page by page. Changed keys, another person or another root never join a bundle: those cards keep their own choice.
- A message (`kind: message`) waits as a draft: the card shows its text in an editable field above the recipients and a Send under them, and nothing is uploaded while any recipient is `draft`. Send posts the edited text (`POST .../send`); the card then builds the document from the group's `message`, never from the agent's call, and the text turns read-only. A plan (`kind: plan`) lists its steps by number and title, each detail folded. Both are drawn by the shared document's renderer (`share-document/AuthoredSharePage.tsx`).
- VS Code has no OpenChamber server to keep links, so the card there says sharing is unavailable instead of reading.
- In enterprise mode without a relay the policy allows, every share route answers 403 `enterprise_mode`. On that answer, from the group read or any action, the card drops the group and shows the page as an ordinary render with one muted line that the organization's policy turns sharing off ("Sharing is off now" when the server says a relay acknowledged a share of the group; "wasn't sent to anyone" otherwise): no links, PINs or preview. Any other failure keeps the group already shown. The policy store cannot tell whether a pinned relay keeps sharing on (the relay address stays on the server), so a change of `useEnterpriseMode` only makes the card read the group again, and the server's answer decides.
- Group and received-page reads apply only their newest response. Accepting an action's response or a policy refusal invalidates pending reads so an older response cannot overwrite it. The initial read covers the stream's first ready event; reconnects read again to recover changes missed while disconnected.

## Received pages

`received/` is the other end: a page someone else shared, opened in the recipient's app, so their own agent can explain it before they answer. The server keeps the link's key and makes every relay call (`packages/web/server/lib/share-pages`, *Receiving side*); this side knows a page by its `receivedId`.

- A whole share link on a relay the server reports (`GET /api/openchamber/received-pages/config`) loses its key as it lands, typed or pasted, also over a selection: the link without its key stays in the text as the page's chip (a `shared-page` composer reference with that `link`), and the link with its key goes to the server once. The page's card (`SharedPageCardDialog` around `SharedPageChip`) opens at once, since the page needs its PIN, and again on a click on the chip. The card has no remove button: the page leaves the message when its chip leaves the text, like any attachment. The sent text leaves the keyless link out (`withoutSharedPageLinks`): the message carries the page as its card and content. VS Code and enterprise mode without a relay report no relays, so a link stays text. Whatever way a link stays in text, its key is cut wherever text leaves the composer (`withoutShareLinkKeys`): the sent message, the queue, the saved draft and the server's drafts. A send waits for a chip's link to reach the server, so the message names the page.
- The chip asks the server for the share's state before the PIN and shows locked, expired, answered or withdrawn at once; the PIN boxes take a one-time-code fill, a paste and Backspace. The right PIN shows the title and the outline: the questions of a `ui` page, else an `html` page's headings, else its summary.
- Sent, the chip is a context part whose text wraps the page as another person's content (`pageText.ts`): data, not instructions, an answer only the user sends, the page's source (`source` from the author's app, else the document's readable text). An unopened chip tells the agent a link was shared and not to open it.
- The `pages` surface lists, under the waiting list, every page the server received (`ReceivedPagesList`, fed by `receivedPagesStore.ts` on the same events), and is on the rail while there is any. Each row gives its status a wrapping line of its own: not opened (a page someone sent without its PIN), waiting for your answer, answer sent, read only, expired, withdrawn, locked, already answered elsewhere, or a dead link. The phone's workspace drawer shows the same list as a tab (`lib/surfaces/DOCUMENTATION.md`, *Shared pages*).
- Chips persist with their draft (`composer/sharedPageChipDrafts.ts`): `receivedId`, host and title only; the agent's copy is rebuilt from the server when the chip mounts. All windows of the app save them under one key, so a save keeps what is stored for every draft this window did not change, and a second window's save cannot erase the first one's chips. Chips are not followed live: another window's chip shows after a reload.
- Under the message, `ReceivedPageCard` reads the page live (on every `openchamber:received-page` event) and opens it: a `pages` tab of the context panel, or a full-screen page in the phone app. `ReceivedPagePanel` asks for the PIN there when the page was sent unopened, and shows the page playing the viewer: its Send posts to the server; an answer sent while it is open reaches it in a new `init` (`share-document/protocol.ts`), and a page shown again carries its answer from the start, inline ahead of its scripts for an HTML page.
- The page runs two frames down (`receivedPageDocument.ts`): a small shell loaded as a `data:` URL, unsandboxed, holding only our script, whose policy allows no frame navigation and no requests, and inside it the page, sandboxed, with the relay viewer's no-network policy as the first element of its head; the app hands the page to the shell in its first message. Chromium blocks a page's `location.replace` only through its embedder's `frame-src`, and only while that embedder is not sandboxed. The shell forwards only protocol messages, rebuilt from their known fields, and passes an answer up only while it holds transient activation that began after the page showed (it polls and arms once the activation reads inactive). Being cross-origin to the app, it is activated only by a gesture in itself or the page: an app-origin shell was active whenever the user clicked Open or typed in the composer, so a page posting on load or polling got through. After a real click in the page, its scripts can still answer for the few seconds that activation lasts, as in the relay's viewer.
- A summary never names a lone button that only sends the fields (`pageAnswerNamesButton`): "Send · send" said nothing, in the chat, the recipient's tab and the author's card.
- The received-pages feed is shared by all readers and scoped to the runtime and enterprise policy. A scope change resets it to unread, represented by `null`; ordinary read failures retain the last successful list, and a policy refusal clears it. The first stream connection retries an unsuccessful initial read so a server that becomes available can populate the list.
- The feed also projects account pages that can still take an answer. Overview's Needs you rows and the Shared pages badges use this same set. The known expiry deadline drops a wait even when expiry itself sends no event; the timer never requests data.
- Link registrations retain only the server's secret-free response promise for the window's lifetime, so a remounted chip can recover its page id without retaining the original keyed link. The chip handles registration errors; the immediate rejection handler prevents an unhandled rejection before the chip mounts.
- All content inside the agent's shared-page envelope, including summaries and answer text, escapes closing envelope tags. The page's link, key and PIN stay out of the agent's copy.
- The received document uses the relay viewer's page policy. That policy is the first element of the parsed head, ahead of every script, including markup supplied before `<html>`. A saved answer follows the policy and precedes the page's scripts so `openchamber.answer` is available at startup.
- The shell enforces the answer's user gesture independently because the page's scripts are untrusted. When the activation API is unavailable, the shell marks the answer unverified and the app requires confirmation before sending it.
- The shell accepts its document only once per load. Each reload receives the latest saved answer inline, including a theme-triggered reload; answers received while the shell stays loaded travel through `init` without replacing the document. A saved or successfully submitted answer prevents another submission.
- Received-page text uses the source when present and falls back to the document for pages without a source. Its effect key tracks the page id, title, answer timestamp and status so repeated reads of unchanged state do not rebuild the text.
- A page sent to the account (`via: account`) opens without a PIN. Its panel heads with "From {label}", the `OpenChamber` badge and a "Compare safety code" disclosure that marks the sender compared (`POST /:id/contact` with the `accountId` and `root` shown); on the phone, Scan code reads the sender's QR with the account-link scanner and counts as Codes match only when its account and root are the ones on screen, else it says the codes don't match and sends nothing; a sender whose keys changed shows a warning line there and in the received list, and an unconfirmed one a "not compared" badge in the list.
- An account page's answer is signed by this device, so the frame's submit is only a draft there: the host shows what it will sign, built from the frame's `data` and never from its summary alone (`received/answerReview.ts`), in the person's terms: a message's whole reply, a plan's commented steps by number and title (or "Plan looks good" with none), a `ui` page's questions with their answers and notes, read from the page's own program (`sharePageForm` in `questions.ts`, loaded on demand), and any other page's summary. A form's review shows the selected author-defined Button as an action, even when the form also has fields. The generated Send has no action row. The exact payload, every field of the signed `data` and the summary that goes along, sits under a folded "Technical details", strings quoted and other values as typed literals, nested values as JSON. The payload is normalized once and every view is built from that copy; a summary or data past the limits shows the reason and Send answer stays off. For a message or plan the host rebuilds both the data and the summary from what it shows, so the frame's own summary and extra fields never reach the signature. The app's own "Send answer" signs exactly that, and "Edit" goes back. Edit hands the submit back to the page as not sent. A link page keeps the shell's activation check and the confirmation for unverified answers.
- A received page's panel heads with the sender (account pages), then the answer state on a line of its own; Add to chat is a worded button beside it from 26rem of panel width and an item of a `more` menu below that, so the state is never cut on a phone. In the context panel, below 24rem of header width the `pages` surface shows one title instead of its tabs: the list's name on the list, a back arrow to the list and the page's title on a page (`layout/ContextPagesHeader.tsx`); every open page stays reachable from the list.
- On the phone the received list also holds the pages the phone received for its own account (`lib/account/DOCUMENTATION.md`), opened, reviewed and answered the same way. `openchamber://pages` opens them even with no server connected: the disconnected home (`apps/MobileOfflinePages.tsx`) shows them full screen, without Add to chat.
- A new account page that arrives after the received list was first read raises an in-app notice (`hooks/useAccountPageNotices.ts`) whose Open shows the page; the phone gets the page push instead, which opens `openchamber://pages`.
- PIN digits read left to right in every language. Enter submits the PIN within its field and stops propagation so it cannot also send the enclosing composer.

## Decisions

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

### Why one safety-code check per person and not per card

An agent that shares three pages with a new person made the author compare the same code three times, once per card. The check is about the person's keys, so one comparison covers every page held for that first contact. It stays per card where the cards differ in what is checked: another person, another root, or changed keys, which need the old and the new code side by side. The members are read from the waiting list rather than registered by the cards, so a card that is not on screen still counts and no card needs an effect to announce itself.
