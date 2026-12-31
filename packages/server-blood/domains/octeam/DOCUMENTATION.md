# Human squad reads

Route the authenticated user action `lead.poolDetails` to
`octeam.details(db, scope, input)`. Add `octeam` and `ocorchestrator`
with `allow_ffi: true`. Use `ocorchestrator.Native`, SQLite with JSON
functions and ICU. Serialize a dedicated connection to the private
orchestrator directory. Pass only records from the validated Squad store.
`Reply` has `status: u16` and `json: str`. Send successful JSON verbatim.
Web slices queue previews at 240 UTF-16 units. Parsing and re-encoding
the result in Blood would replace a trailing high surrogate. See the
driver for embedding the payload in an envelope. Errors carry a JSON string
for the control error envelope. Propagate `ocorchestrator.Error` as a
failure and discard cancelled responses.

The host derives `Scope { authorized, caller, session, found, lead, cancelled }`
after checking user authority, project, machine and directory. Set `caller`
to `"user"` only for human control. Bind `session` to the authorized target,
`found` to a successful session lookup and `lead` to the current `readLead`
result. Propagate lookup failures separately. Keep the metadata lock through
the read or recheck authority and lead identity before sending. Never trust a
scope supplied in the input.

The owner and pool ID constrain each SQL read. Derive queue and selection
from one body revision through `ocsquad.decode_pool`, including older
records without an index. Ignore stale schedule versions. Reads restore
titles and old defaults in memory and leave the stored revision alone.
Queued rows use scheduler dependencies and current phase reservations.
Only the owner sees which squad holds a resource. The queue omits the
coordinator, includes `messageRevision` even when the count stays fixed,
and returns the stored unit result. Only finished manual squads can fall
back to an assessment derived from task records. Only an
explicit task read or selection includes the full brief. Artifact reads
also require a live reference from the named task. No read claims work,
delivers messages or emits an event.

`messages: true` returns the complete public list. Web strips unknown
pagination fields and rejects a task key with this flag. For a private
human view use `octeam.page(db, scope, poolId, taskKey, after, limit)` with
an exclusive message ID starting at 0 and a limit of 1 through 50. Match
sender task and addressed tasks, falling back to names for old records.
Use `after` and `hasMore` from the reply. Keep this helper off the public
action catalog. `squad.messages` still uses SQUAD and `lead.team` uses
`oclead.apply` with its authenticated session and live inventory.
