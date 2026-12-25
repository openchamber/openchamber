# Several instances of a JS app in one engine

`<Window>` renders a second window from the app's one VM, so both share every module, signal and global. An app whose state is global (one open document, one draft, one focus) cannot give each window its own without rewriting that state.

`nsh/desktop` gets `Instances`. `Instances.start(data?)` runs the app's bundle again in a VM of its own, in the same process and engine. The new instance reads its `id` and `data` and declares its own windows. `Instances.stop(id?)` runs its cleanups, closes its windows, cancels its requests and frees its memory. The first instance is the app and runs until the app quits.

All VMs render into the engine's one core, so Rust code, `nsh/storage`, the theme and the connection the app keeps in Rust are shared. The driver's loop does not change: `Script` holds the VMs and hands each event to the one it belongs to.

- **Ids.** The VMs count nodes, animations, calls, menu items and requests with the same counters (`Ids`), so an id names one thing in the engine. A VM knows its own ids, and `Script` asks when more than one runs. With one VM it asks nothing.
- **Root events.** Events of the root, the environment, displays, theme and frames go to every VM.
- **Shortcuts.** The root has one table of shortcuts, which each VM used to send whole. The core now keeps a table and the wish to hear keys per instance and joins them, so one instance's shortcuts neither replace another's nor go with it. A binding of no window (made in the app root, or from a microtask or an event) fires in every window of its own instance only.
- **Posted calls.** Each VM has its own queue (`Posts::sibling`), so stopping one does not close the others'. They share the marker that keeps an op's posts before later ones.
- **Stopping.** What a VM's finalizers release after its state is gone still reaches the core (`state::retire`). Otherwise the nodes and animations a module held would stay in the core for good.
- **Rust.** `nsh_core::element::app_instance()` says which instance the running Rust code belongs to: a function it called, a task that function started, or a component it shows, also when another instance's write draws that component again. `on_app_instance_stopped` tells when one is gone, so Rust can drop what it kept for it. An instance that could not start is told of as gone, too.
- **Out of memory or over a budget.** Another instance's VM goes with its windows and the app stays. The first one stops the app as before. A quota of the core (`max_nodes`) still stops all of them.
- **The bundle.** It is read again from its file, and refused if the file changed since the app started: an update may have replaced it with code for another runtime. A bundle that did not come from a file is kept in memory only if the app imported `Instances` as it started.

Windows need ids no other instance uses. A VM costs what the app's own costs. An app that starts none holds nothing for it.

On the web and in embedded hosts without the engine's loop, `start` throws a `TypeError`.

Tests: `cargo test -p nsh-engine --features js --test engine instances` opens and closes an instance four times and compares the core's nodes and the JS heap after each, and stops one that runs out of memory. A third asks Rust for the instance in each way an app reaches it, and a fourth presses a shortcut in both while they run and after one stopped.
