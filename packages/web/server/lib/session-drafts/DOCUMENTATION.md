# Session drafts

Drafts of new sessions the user started and left before sending. The server
keeps them for every client, so a draft begun on the desktop shows in the
sidebar on the phone too and opens there with its attachments.

## Storage

- `session-drafts.json` in the OpenChamber data directory: `{ version: 1,
  drafts }`, each draft with its id, directory, project id, optional target folder id, `lead: true` when it starts a lead, text, confirmed
  mentions, attachments and times. A file that does not parse as a store is a
  500, never an empty list.
- Attachment bytes live in `session-drafts/<draft id>/<attachment id>`. An
  attachment is `data` (bytes stored here, from the user's device) or `path`
  (a file on this server, attached by path, stored as the path only).
- Ids are letters, digits, `_`, `.` and `-`, so no id leaves the folder.
- At most 200 drafts, 20 attachments and 25 MB of attachment bytes per draft.

## Invariants

- Draft and attachment ids start with a letter or digit, excluding `.` and
  `..`, and destination paths are checked again before writing bytes. An id
  cannot escape the draft folder even if an earlier validator changes.
- Request limits account for base64's extra third of attachment size. Client
  responses expose server paths only for path attachments and omit the private
  storage location of uploaded bytes.
- A save decodes and measures every attachment before it writes the first one.
  Cleanup runs only after a successful save, so bytes written before a 400 or
  413 would stay on disk with no draft that owns them.
- The byte limit covers new and kept attachments together, in any order, and
  applies only to a save that adds bytes: a draft an older build stored over the
  limit still saves its text.

## Routes

- `GET /api/session-drafts`: every draft, without where the bytes live.
- `PUT /api/session-drafts/:id`: creates or replaces a draft. An attachment
  carries `dataUrl` when its bytes are new, `path` for a server file, or only
  its id to keep what the draft already holds; anything else is dropped, and
  files no longer listed are removed. `attachmentNotes` adds or updates notes
  about files too large to upload with the draft, and `removedAttachmentNotes`
  lists the note ids the client removed. A save that names neither keeps the
  stored notes, so a client without the file, or an older one, cannot clear
  another window's note by editing the text.
- `DELETE /api/session-drafts/:id`: removes the draft and its files.
- `GET /api/session-drafts/:id/attachments/:attachmentId`: a stored
  attachment's bytes.

Writes are serialized, and each one that changes the store sends
`openchamber:session-drafts-changed` to every connected client, which reads
the drafts again. Answers can arrive out of order: a client ignores a list
older than the one it shows, and one that misses its own save or discard. In
the second case it reads again once its writes to the active server are done,
unless a newer read has started. When a list shown during a save has a newer
edit of that draft, or lacks the draft, the client reads again after the
save's answer, and the answer does not replace the newer edit. The client side is `packages/ui/src/stores/useSessionDraftsStore.ts`
and the sidebar's Drafts section (`packages/ui/src/components/session/sidebar/DOCUMENTATION.md`).
VS Code has no OpenChamber server and does not use these routes.
If the change callback throws, the completed write remains saved and clients
read it on their next load.

### Account sync imports

`createSessionDraftsStore` supplies the same queue and atomic writers to the
HTTP routes and sync adapter. `importItem` gives its planner the current draft
while holding the queue so revision checks precede any write. The import
keeps draft ids and timestamps. Attachment bytes are replaced by rename;
a downloaded file becomes visible through HTTP after its pending flag clears.
A failed snapshot write keeps the pending flag and the download can be retried.

`subscribe` reports completed writes, with a user hint for HTTP saves and
discards, and signals when an attachment read opens a pending draft.
Concurrent attachment requests for that draft share the open. The API lists
pending attachments and `attachmentNotes`; the latter describe uploads or
paths that stayed on another machine and are separate from sendable files.
The draft list resolves merged folder targets through the folder store and
keeps the original id in the persisted draft.

A manifest removal detaches the attachment from the draft. The next sync
scan unlinks a detached file whose stamp matches its last saved stamp, so
the source can publish a tombstone if the other device never opened the
attachment. Detached attachments are absent from HTTP responses. The
store initializes stamps for older saved files on their first sync scan.
A stamp mismatch preserves the file. The store moves a removal candidate
to a private staging directory before the final check. The rename changes
the inode's change time, so that check compares its identity, size and
modification time. If another writer
replaces the attachment during the move, the store restores the changed
file without overwriting a newer one. A file that cannot be restored
remains under `session-drafts-recovery/`.

## TypeScript conversion boundary

`routes.ts` imports Express for its JSON middleware and receives the Express app
from `server-frame/feature-routes-runtime.js`. Its conversion uses
`../shared/http-contracts.js` for the app, request, response and handlers.
`../shared/express.d.ts` supplies the existing factory and JSON middleware
declarations. Request bodies retain their external types until validated.
Stored draft and attachment types are inferred from their Zod schemas. Files
must pass those schemas before their contents enter the typed store.
The missing-file error guard checks unknown filesystem failures, including
objects and functions carrying an `ENOENT` code.
