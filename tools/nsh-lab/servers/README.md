# Private synthetic servers

Each box runs real OpenChamber and OpenCode on loopback in a private Linux
network namespace. Only synthetic session aliases are writable. Use a
dedicated worker with a disposable seed. Never supply an existing database,
account, user home or live server. The commands make no model requests.

## Configure the machines

Install `servers/` and `integration/` together. Use the
[machine map](../config/machine.example.json) at
`~/.config/nsh-lab/machine.json` or set `NSH_LAB_CONFIG` to an absolute
path outside the lab. Set `local` to `client` on the client. Configure
`servers.ssh` as a trusted SSH alias and `servers.root` as the absolute
installed lab path. The worker reads its own map under its own login.

The Linux worker needs `local.base` pointing at the sealed `e48fb08b`
tree, a private `local.proof` outside the checkout and `local.reactRef`
pointing at the prepared React reference. The latter supplies `bun.lock`,
root and web dependencies, built-in extensions, account-core and SDK builds.
Use Python 3.10 or newer, a systemd user manager with cgroup v2, Bubblewrap,
user namespaces, OverlayFS, `unshare`, `lsns` and 12 GiB of free space.
Node 24 with module hooks and OpenCode 2.5.0 must be available inside
the read-only `/usr` mount. The worker uses `/usr/bin:/usr/local/bin`.

The worker stages the server under `proof/nsh-lab/servers/ROOT_HASH`, alongside its
private seed and overlays. Each server pair gets a separate PID namespace,
fresh environment, temporary credentials, isolated HOME and temporary files.
The sandbox receives the prepared server sources and dependencies read-only.
The client exchanges JSON over SSH. No forwarded port is needed.

## Keep a box across shell calls

Run from `servers/` on the client. Keep the same OpenCode session or set the
same `NSH_LAB_AUTHOR` in each shell. Keep the returned box ID.

```sh
box=$(./space new | python3 -c 'import json,sys;print(json.load(sys.stdin)["box"])')
./space add "$box" s01
./space add "$box" s02
./space list "$box"
./space get "$box" s02
./space delete "$box" s01
./space assets "$box"
./space status "$box"
./space stop "$box"
./space restart "$box"
./space migrate "$box"
./space destroy "$box"
```

Aliases range from `s00` to `s29`. Add and delete are idempotent. Get
returns a null ID for a missing alias. After a lost reply, read the alias
before retrying. Ownership protects cooperating agents. Anyone controlling
the shared Unix account or its environment can impersonate an author.

Two boxes can coexist. Each user service gets 70% CPU, 1050 MiB RAM and no
swap. `new` prepares the seed and leaves the pair cold. `status` never boots
it. After 12 idle seconds the servers and private mount exit. `list` wakes
the same writable copy. The supervisor expires at 900 seconds, or 30 seconds
for `new short`. Destroy, expiry and runner death trigger systemd cleanup.
`kill-runner` deliberately destroys the owner's box for recovery testing.
The final box releases the shared seed and staging. After a reboot, create a
fresh box. Inspect stale unit and mount state before removing any old files.

`migrate` checks SQLite integrity and the empty code-mode table, reconstructs
its pre-metadata columns and removes that migration entry. OpenCode reapplies
its migration on boot. The test compares session IDs, migration history,
columns and integrity. This covers a reconstructed synthetic schema.

`assets` reports loaded module hashes through readiness and session listing,
package versions and hashes for the reference lockfile, built-ins, account-core
and SDK. Lazy paths that stayed unloaded are outside that measurement.
`mountSetupMs` ends at private mount confirmation. `readyAfterSetupMs` ends
after the proxied list succeeds. Both exclude SSH.

## Test isolation and cleanup

Run `python3 -B controls.py` for two local checks without a worker. A shared
proof directory must give each installed lab root its own state, locks and
service names. A worker that stalls inside a JSON line must be killed and
reaped. Each complete worker reply has a 30-second deadline and a 1 MiB limit.
The Unix control socket uses a single deadline for each complete frame,
including a client that keeps sending one byte at a time.

On a worker reserved for this check, run from the client with a new report
path outside the checkout:

```sh
python3 check.py "$HOME/space-proof.json"
```

The check creates two synthetic authors, rejects cross-author operations and
verifies migration, restart, idle recovery and TTL. It checks the private
mount namespace, recorded processes, cgroup, host mounts and remaining units
after cleanup. Reports contain synthetic IDs. Keep them private.

## Compare disposable copies

From `servers/` on the client or worker:

```sh
./lab prove
./lab show
printf '%s\n' list add delete crash list quit | ./lab play overlay
```

`play` also accepts `backup` and `full`. `add` creates Added once, `delete`
removes Delete and `crash` kills the pair. Listing after a crash or 5 idle
seconds wakes the same copy. EOF or `quit` discards it. A transient unit
limits the benchmark to 150% CPU, 2300 MiB RAM, no swap and 5 minutes.

`prove` publishes `proof.json` under private worker state only after success.
The seed contains two API-created sessions, a 16 MiB SQLite test blob and
a 32 MiB file. The servers stop and checkpoint the WAL before cloning.
Four samples compare full copies, SQLite backup with other files copied,
and overlays. Overlay setup time is part of boot. Disk usage counts the
writable upper layer separately. Database writes can copy up an entire file.
The proof checks peer isolation, seed hashes, integrity and recovery after
acknowledged writes and idle exit. It does not simulate power loss. Replay
times cover five batches of 1,000 in-memory sequences of three recorded
responses. No traffic or credentials are saved in the benchmark receipt.
