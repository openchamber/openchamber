# Check lab transport

`./lab transport COMMAND [ARG ...]` gives one command and its children a private SSH connection scope. `integration/ssh_session.py` owns the sockets and removes the scope when the command exits. `integration/bridge.py` builds the remote commands. SSH resolves aliases from the operator's configuration. Each host reads its own machine map.

Run the offline checks from the lab root:

```sh
python3 -B transport/check-routes.py
python3 -B transport/check-receipts.py
```

The first check constructs BB, gallery and replay commands with quoted paths and rejects a missing root. It creates a temporary external machine map. The second uses your configured map and the local PNG codec. It tests damaged rectangle fallback and request recovery after invalid receipts. Both run without SSH.

## Network probes

Only use these probes in an approved window from a client with distinct BB, gallery and replay hosts. Configure `ssh` aliases and absolute `root` paths in the external machine map. Set `NSH_LAB_CONFIG` to its absolute path or use `~/.config/nsh-lab/machine.json`. Keep credentials in SSH.

```sh
python3 -B transport/probe.py cold
./lab transport python3 -B transport/probe.py warm
python3 -B transport/probe.py handshake
python3 -B transport/probe.py interrupt
./lab transport python3 -B transport/probe.py idle
```

The probes time connection setup, route health and a synthetic 256 KiB payload. The warm check verifies distinct hosts and control sockets. Run `idle` or `loss` inside a fresh dedicated `./lab transport` scope only. `loss` interrupts that scope's own connection and verifies that a stale request cannot reconnect and repeat its command. `term` creates a separate child scope and checks cleanup on termination.

`idle` waits for the configured idle limit plus two seconds. The published socket is a hard link and can outlive the process. The probe checks that `ssh -O check` fails and the old PID is gone. The next command must replace the stale link at the same path and run through a new master. Releasing the scope also removes stale links.

`interrupt` checks four points in SSH setup, each in a private scope:

* `save_owner` raises `KeyboardInterrupt` just before the client records the master.
* `pid_timeout` fails the first PID check after the socket opens.
* `fork_failure` reports an `ssh -f` failure after the socket opens but before the client records its inode.
* `deferred_signal` sends SIGTERM to the probe during setup. The workload handler must run exactly once, set its pressure flag after setup and allow the command to succeed.

Each case checks that the first master exits and its socket disappears, then reconnects, runs `true` and checks executable availability at the configured BB root. It verifies that the second process and its scope are gone on exit.

`interrupt` also tests `swapped_cleanup`. Just before `ssh -O exit`, it replaces the first master's published socket with a link to a second test master. The first PID must exit. A command through the replaced path must reach the second master before the probe closes it separately.

`integration/prove-transport-work.py` exercises the full work client and requires a live window. Replay owns the Drive scenarios.
