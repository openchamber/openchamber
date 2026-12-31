# Runtime binding

Each Linux registry worker owns one immutable row for one supervisor launch.
The supervisor chooses a fresh 128-bit random generation before each launch.
It must admit only one live row for the instance in the profile writer, revoke
the old one and wait for its worker before replacement. Nothing is persisted.

The trusted launcher supplies the instance from the active runtime registration,
the machine from the local relay public identity, and the runtime it controls.
An empty space means an explicit host launch. For an isolated launch require
the host manager's verified running container and gatekeeper, owner, space role
and exact ID from inspected labels. The ID syntax check alone cannot establish
this. A directory, settings, process environment, account lease, or a reply
from the space cannot supply that evidence. Without these sources do not issue
`binding-v1`. Never give the channel to a space or its processes.

The parent creates a private Unix stream socketpair before fork. Native gets
fd6 only on a confirmed grant after handoff admission. The registry gets the
other end, a pidfd for that native child and the read end of a dedicated pipe.
Only the launch authority holds the pipe writer. Close it immediately on
revocation, lifecycle loss or any change to the row or its supporting evidence.
Drop duplicate descriptors before serving. `ocrb_serve_epoch` shuts down the
socket on return. The caller closes the borrowed descriptors. Epoch is the
independently verified membership epoch. Zero disables membership, including
all launches via `ocrb_serve`.

Provide `ocruntimebinding.Wire` at the root. Attach once before workers.
Each read requires a fresh challenge response on the pinned socket. The
supervisor peer check supplements the privileged launch grant. The registry
prioritizes exit and lifetime loss over requests. Short frames, timeout, or
changed replies invalidate the client until process restart. A signal does not:
Go interrupts its own threads, so every private channel repeats an interrupted
`poll`. `signals.c` checks it. The result is a
point-in-time observation. Repeat it under the writer after each yield and
before use, together with the independent account and policy checks. A binding
does not identify a person or grant an action.
