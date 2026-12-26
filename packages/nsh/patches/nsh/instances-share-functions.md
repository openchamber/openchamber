# The windows of an app share the functions read from its file

Each instance of `js-instances.patch` has a QuickJS runtime of its own and runs the same code, so each read the same functions from the app's mapped file again: 8 MB per extra window, with the texts and variable names in them.

The runtimes that share a table of names (`instances-share-names.patch`) now share those functions too. The first instance owns them. The others find one by its place in the file, in a hash table the owner has only while another instance runs.

**What is shared is the code as it stands in the file, and nothing a window makes while it runs.**

- A shared function (`JSFunctionBytecode.is_shared`) holds bytecode, variable names, line numbers and constants that are numbers, names or other shared functions. It has no realm. `js_function_realm` gives the one of the runtime that runs it.
- What a closure captured, its `this`, its properties and its prototype lie in the function object, which each runtime makes for itself. So do modules, globals, signals, promises and frames. A window's server and credentials are held there or in Rust under the window's id, and a shared function has no field that could point to them.
- Only `JS_ReadObject` writes to a shared function, from the file. It fills in what was left unread, which is the same for every reader.
- A template object belongs to a realm, and a long BigInt or a string of digits is freed in the heap of whoever drops it last. Each runtime keeps its own, found by place (`js_late_const`).

**Who frees what.** Shared functions are allocated from the owner and counted by all, without locks, since all VMs of an engine run on one thread. Only the owner's collector visits them; references of other runtimes look to it like ones from outside. The owner is freed last (`names::Owner`).

**The first window alone.** Until another instance reads code there is no table and nothing is marked shared. When the first other one does, `js_share_functions` goes over the functions the first has read, once.

**Where it applies.** Mapped code only, as in `quickjs-functions-on-use.patch`, and only instances that share names. A build with the JIT's ABI never shares: its counters and compiled code belong to one runtime. The app is built without it.

New code in `quickjs.c` must take a function's realm from `js_function_realm` and a constant from `js_get_const`, and must not keep anything of a run in `JSFunctionBytecode`.

Test: `cargo test -p nsh-js names`.
