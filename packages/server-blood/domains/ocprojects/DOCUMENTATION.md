# Project and folder decisions

The host supplies a fresh, sanitized settings snapshot for one local runtime.
Project IDs and canonical paths are unique. Preserve project order and pass
`activeProjectId` as `active` and `lastDirectory` as `last`. Decode the marked
header and first query value and expand home and relative paths as in
`projects/project-directory-runtime.ts`. Keep an invalid explicit candidate
nonempty so it cannot silently select a default. Only opt-in projectless reads
set `no_project`. `Selection.Invalid` names the last failed candidate so the
host can return its actual validation error.

`select` uses successful host observations. Exclude refused, remote, space,
unreachable and non-directory entries. `identify` mirrors the owner lookup in
`projects/session-directory.ts`. For external trees supply the closest verified
linked checkout, with a matching common directory and gitdir backlink, and
repository keys from fresh assessments. A missing match gives no access.
Registering a new project or moving a session requires the existing host flow.

Use `admit` for an existing project. Pin the authorized root spelling and its
canonical target independently of the request. Supply one fresh `Location`
per POSIX directory prefix from that root through the target. `confined`
rejects missing evidence, retargeted roots and resolved prefixes outside the
boundary. Pass only normalized absolute paths. A snapshot cannot detect a
substitution after the check or see intermediate hops inside one realpath
call. Use `ocfiles` for descriptor-based confinement at file access time.

`evaluate` expects the current `opencode-trust/assessment.ts` result for the
exact spelling, plus that repository's fingerprints from the existing store.
Use an empty list for an unreadable store and no assessment for a failed scan.
Only a completed scan can report no findings. An alias and its target need
separate approvals. The host owns discovery, seeding, cache invalidation,
disabled MCP server checks and serialized atomic writes. `approve` compares
the shown fingerprint with a fresh scan. `withdraw` removes all fingerprints
covering that scan, including legacy approvals shared by the same repository.
Discard prior decisions on any change. Never persist these projections as a
second registry.
