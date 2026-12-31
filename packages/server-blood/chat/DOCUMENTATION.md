# Interrupted MOVE recovery

Run `move-recovery.mjs` from a private scratch directory outside the system
temporary directory. On Linux, bind mount `direct/libexec/opencode-server`
read-only at `./opencode-server/core`. On Windows, use the same NTFS volume
as the installation so the fixture can hard-link the server and its siblings.

```sh
node /path/to/chat/move-recovery.mjs /path/to/direct [plain|carry|source-edit|target-edit]
```

Omit the mode to run all four cases. The parent asks Core to move an idle
child. An active session would queue the request until the tool returns,
so the test could never interrupt the move after Core commits the location.

The fixture advertises a loopback proxy in Core's startup line and holds
the MOVE response until it kills the server. That leaves no chance for the
server to reverse the move or record completion. The proxy preserves the
supervised Node PID and duplex pipe. Windows checks the live PID and requires
sibling executables. Managed plugins require the packaged module tree under
the test entry. On Linux the next server can adopt a surviving Core, so the
fixture holds its lease across both restarts.
