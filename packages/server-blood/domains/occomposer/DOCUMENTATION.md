# Composer configuration

## Single-file JSONC edits

`parse_config` reads one object. Pass an empty string for a missing file.
`edit_config` takes the original text and the complete desired object for
that file. Start from the parsed object, never a merged configuration.
Omitted keys are removed and explicit nulls are stored. No changes return
the original bytes. Invalid input or an edit that fails validation returns
`None`. The caller owns authorization, locking, revision checks and writes.
Repeated keys resolve to their last value. A changed document drops shadowed
entries. Numeric equality compares decimal digits without rounding large
integers through a floating-point conversion.

## Global warming writes

Under the existing server configuration writer mutex, call
`r.put(route, body, now) { change => occomposer.save_warming(paths) { doc => change.apply(doc) } }`.
Only the selected user document enters this callback. The host supplies
the target CLI's canonical, authorized `config` and `custom` paths plus the
checkout and worktree boundaries. Keep those directories stable while the
lock is held. An explicit global file takes precedence, followed by user
`opencode.json`, then user `opencode.jsonc`. A new file uses `opencode.json`.
A project override or user overlay can still hide a successful global change.
For the pricing check, pass `occonfig.warming_layers` with authorized folders in
`getConfigSourcePaths` order to `Runtime.reply`, including both user files,
custom and authorized ancestor files, direct before `.opencode`.

The callback returns `None` for success and no-op, or `Some(message)` before
the runtime changes local mode on failure. A duration edit inside `warming`
preserves its siblings. The writer stages each replacement at mode 0600
and skips the backup for documents with secret fields or opaque arguments.
The host serializes these calls with all other config writers. No lock is
shared with a separate CLI or editor. A fresh read before replacement detects
edits during planning, not races with the replacement itself.

## Machine settings

`machine.blood` holds the rules for compaction, `warming` and the video model.
`set_*` take the parsed user file and return the whole new one for
`edit_config`, `Unchanged`, or `Refused` when the file holds something else in
that place. Validate a request with `compaction_update` or `video_update` first.

## Other composer calls

The HTTP owner checks the principal, enterprise policy and project access. Pass
canonical absolute paths from that decision. `config` is OpenCode's user config
directory, `directory` the optional checkout location, `worktree` the highest
allowed ancestor for markdown discovery and `custom` the optional config file.
Omitting `worktree` limits discovery to `directory`. Use stable private roots
with a single writer. Components are checked for symlinks before access, but
concurrent filesystem substitutions are outside this contract.

Serialize `visibility` with **the same ocsettings.Reader and mutex** used for
settings GET. Use its own data directory and Unix milliseconds. `None` reads,
`Some` updates. Empty `json` means send the status without a JSON payload.
`settings/model-visibility.ts` limits the combined list before normalization.
`preferences.json` takes precedence over the settings mirror. On first save,
copy all profile entries because the reader stops taking profile values from
the mirror as soon as preferences exist. Invalid or unavailable files block
writes. Before publishing a new mirror, preserve displaced profile values
missing from preferences in `settings.legacy-profile.json`. The earliest
saved value wins. An unreadable or malformed backup blocks that operation.
Each replacement is atomic. If the second fails, restore the previous
mirror. A process crash between replacements can leave a stale mirror.
Migration uses the web registry's explicit profile allowlist. The reader's
private projection admits unknown keys before filtering the public response,
which is too broad for storage.

Serialize `apply` per configuration owner, including account imports. Forward
`global_snippets_changed` to the snippet sync owner after successful edits.
`Operation` covers the composer calls in `opencode/config-entity-routes.ts`.
`SetDisabled` is the `{ disabled: boolean }` patch sent by `AgentsSidebar`.
Other agent edits and revision guards belong to the full agent editor.
Pass repeated query names to `Commands`. The single-command operation returns
the `/config` entry. `CommandSources` returns the metadata for the editor.
The HTTP server passes ICU ordering to `apply_by` for disabled agents.
The HTTP owner rejects project-scoped command deletion without a checkout.

Markdown overrides JSON. JSON lookup follows custom, project, user JSONC,
then user JSON. Unreadable user configuration fails the affected lookup.
Malformed project JSONC is skipped as in `config-files.ts`. An edit keeps
comments outside the selected entry and writes a `.openchamber.backup`.
`opencode.json` may be a link that stays inside `config`, or inside `directory`
for project files, and not in `.git`. The edit goes to the file behind it, the
link stays and the backup is beside the link. Command Markdown can also be
linked within its own root, excluding `.git`. Updates follow links to `.md`
files, while deletion removes the final name, including a symlink itself.
Command deletion removes the winning project and user markdown files and
the winning JSON entry. Rollback on ordinary errors assumes the original
paths remain writable. There is no crash transaction across files.
The disabled toggle preserves unrelated agent fields and declared IDs.
Command template references may only write within their owning root.
Project references into user configuration are refused.

Snippet aliases are case-insensitive, canonical names win and project files
override global files. A write to a new name or scope publishes the new file
before removing the old one. This works across devices. The old file survives
if publication fails. Tests target case-sensitive Linux filesystems.
Ordering approximates English collation for ASCII names. Files and expansion
input budgets are 16 MiB, expansion depth 256, YAML depth 64, JSON depth 1024.
