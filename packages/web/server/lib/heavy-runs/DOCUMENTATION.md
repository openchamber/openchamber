# Heavy runs

Builds, stands and suites share an admission queue in the operating system
user's home directory. Each computer manages its own queue, including the hub.
The wrapper never stores command lines or environment variables. A label and
session id identify the work to the person looking at `openchamber-heavy status`.

## Why the queue runs inside the caller

A job keeps its shell permissions, current directory and environment. There
is no command-execution server. SQLite serializes admission across processes,
including separate OpenChamber installations for the same user. Tickets are
ordered by insertion. A dead waiting or running process gives up its place
the next time anyone reads the queue.

A background `wait` exits on admission, so OpenCode's ordinary shell result
wakes the session. The reservation lasts two minutes and its ticket can be
claimed only once by the same session. `run` combines waiting and execution
when there is no agent to wake. POSIX execution keeps the admitted PID; on
Windows the slot transfers to the spawned process. A stand holds its slot for
the lifetime of its foreground command. A command that daemonizes must use
its foreground option.

The default takes one slot per 8 GiB and per three available CPU cores,
bounded to one through four slots. `openchamber-heavy limit N` sets one shared
limit on this computer; `limit auto` restores the hardware default. Lowering
the limit allows current work to finish. Memory pressure can delay even the
first queued job. Shell commands started outside the wrapper do not reserve
capacity.

## Checking that admission wakes an agent

On an isolated OpenCode stand, set the limit to one and start a labelled
holder. Give a real agent the queue instructions and one request to run a
command that leaves an observable result. Wait for the agent to name the
holder and for its session history to show an idle event while its request
is still queued. Only then stop the holder by PID. Without sending another
prompt, check for the completed background-shell notification, the agent's
claim, the running queue entry and the command's result.

## Why only the desktop runtime hides the job's window

The desktop app runs the wrapper with its own windowed executable, which has
no console. Windows then opens a visible terminal window for every console job
the wrapper starts. Hiding the spawned process gives the job a hidden console.
Node has no option that hides only the console, so a GUI program started
directly through the queue also opens with a hidden window and holds its slot
unseen. Under plain Node the wrapper shares its caller's console and opens no
window, so there the option stays off and GUI programs show as usual.
