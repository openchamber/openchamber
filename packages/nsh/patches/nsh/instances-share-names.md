# The windows of an app share one table of names

QuickJS keeps every property name, variable name and symbol once per runtime, in a table of atoms. Each instance of `js-instances.patch` has a runtime of its own and runs the same code, so each built nearly the same table again: 36,000 names, 4 MB.

The runtimes of the other instances now use the first one's table. Nothing else is shared: objects, shapes, globals, `Symbol()` values and limits stay per instance.

- All VMs of an engine run on its one thread, so the counts of an atom need no lock. A runtime on another thread never shares: only the one `Host` creates right after `JS_SetNextRuntimeNames` does.
- Atoms and the table are allocated from the first runtime and count against its memory limit, so an instance with a limit (`Limits`, `nsh run --limits`) keeps a table of its own. The desktop app has none. A string an instance turns into a name is copied there, so closing its own heap (`instance-own-heap.patch`) frees nothing the others use.
- An instance's allocator holds the first runtime (`names::Owner`) and drops it after `JS_FreeRuntime`, so the table goes last in whatever order the VMs close.
- An atom an instance leaks used to go with its runtime and now stays until the app quits. After 30 windows opened and closed the first instance had as many names as before.
- `Symbol.for` values are atoms, so instances see equal ones as the same atom. JS cannot tell, since no value passes between instances.
- Only instances with a heap of their own share, so Windows, the web and tests' VMs keep one table each.
- `quickjs-jit-sys` checks the fingerprints of its own patches, so `build.rs` applies `share-atoms.patch` last. Any later change of `quickjs.c` that uses `rt->atom_*` needs `JS_NAMES(rt)->`.

JS heap of an extra window on Linux with mapped code and a server: 40.4 MB before, 36.4 MB after.

Test: `cargo test -p nsh-js names`.
