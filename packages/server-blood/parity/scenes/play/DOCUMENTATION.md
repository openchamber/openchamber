# Scene runner modules

## Sandbox and fixtures
The runner uses bwrap so every server sees the same paths under `/p`, including each scene's `/p/s/<scene id>` root. A fixed Git author and committer date makes Git objects identical across fixture copies. Each fixture is built once into `/p/s/.fixtures/<name>` and copied to the scene root. A fixture is rebuilt when a copied file or Git config embeds the fixture cache path or the network path of this scene name, or when a worktree or bare config would not survive the copy; patchable config files have the cached path replaced with the scene path.

The Git wrapper and scratch folder live in one temporary directory that is removed when the run ends.

## Canon and generated scenes
Canon entries give one valid successful request per address, from which broken variants are derived. A route placeholder `{}` is filled from the first kept id, then from a body id of a setup step or the canon entry itself.

Walk scenes draw steps from each fixture's canon and scene steps using the seeded generator. Derived and walk requests wait for worktree bootstrap status because a worktree finishes in the background after its answer.

## Normalization
Opaque ids, hashes and random ids differ between the two server copies, so each occurrence is mapped in first-seen order to `<id N>` per scene and per server. Values that embed the per-server port, loopback port, saved login, repository token, UUID, random worktree name, temporary integrate worktree name, embedded clock, inode and time in a working-tree range revision, or archive commit hash are replaced by stable markers in `normalize.ts`.

ETags are content digests in a server-specific format while the body is compared itself. Remote client entries are sorted and their generated ids and token hashes blanked because those values are minted per server.

## Comparison
Snapshot and data comparison retries once after a short wait so a late writer or delayed event is not reported as a difference. Data stores only grow, so scenes compare records added or changed since the scene started; `project-identities.json` is reconciled asynchronously after project registration. A changed data file key is normalized, so the untouched side is looked up by its original filename.

Only `openchamber:worktree-changed` events are compared: the Git routes publish worktree topology there, while the event stream also carries other groups' background work. OpenCode background polling reads are ignored in stub request comparison.

## Requests, stand setup and cleanup
A kept address also exports its origin as `{{name_origin}}` for later steps. `PARITY_TEST_SKIP_SH` skips a scene's shell step on a named server to prove that a difference is seen.

Project registration runs before token minting and is verified on both servers because each server reloads settings from disk. Startup chatter and settings-watch events from registration are drained before scenes start.

Event streams are stopped and each server's `s/` working folders and the scratch folder are removed after all scenes run. A server may still write into a scene's folder while it is removed, so a failed removal is ignored. Results are sorted in selected scene order so the output is deterministic.
