# Worktree and remote reads

The worker supplies the authorized canonical checkout root, including for a
linked checkout. Git administration files and their pointers must have a trusted
owner. A listed path does not grant filesystem access. Reads use `std.sys.Host`,
`git` and `ocgit` without running Git, starting observers or contacting remotes.

`list` reads the main HEAD and the linked HEADs from the shared registry. An
absent checkout may still have its HEAD, branch and pin. A lock keeps it from
being prunable. On potentially offline volumes use `registry` instead of `list`.
It reads only the Git administration data and leaves `prunable` false. The
reachability owner may set it for an unlocked linked row only when the volume
is reachable and its `.git` file is confirmed missing.
`Listing.json()` follows `getWorktrees` in `git/service.ts`:
the lock and its private reason are absent from the response. A detached HEAD
has an empty branch. During rebase or bisect, the original branch supplies the
title and pin. The owner sets `integrate_checkout` and `contributor_revision`
on rows by path before serialization. It must handle a failed provenance read
as an error and observe nonempty topology separately.

`primary_root` takes the authorized root and the requested canonical directory.
`remotes` omits disk destinations and keeps empty address columns for configured
remotes without URLs. `remote_url` also handles named disk remotes and defaults
to origin. Git's `remote get-url` returns the remote name when there is no fetch
URL. Return `std.json.encode` of either result. Never append
raw Git configuration to errors. The caller handles missing directory parameters
as 400 and read failures as 500.

`parse_batch` applies the 200-directory limit after deduplication. Map `Missing`
to "directories array is required" and `Limit` to "At most 200 directories may
be read at once", both 400. For each authorized key call `project` with the
root, or `project_worktrees` with the enriched listing. Pass `None` for a denied
directory or unavailable listing. Return the entries in order under `projects`.
Status and root can fail independently. Status has the limitations of `ocgit`.

The reader targets local UTF-8 POSIX repositories. It reads shared config and
enabled worktree config. Global config, conditional includes, external helpers,
custom Git directories and unusual URL normalization may differ from Git and
the web URL parser. Pins expect positive integer milliseconds. A registry
changing during the read can cause a failed snapshot. No pruning, resume,
checkout, remote mutation or network operation belongs to this reader.
