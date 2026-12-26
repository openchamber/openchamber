# Read a function's code when it is first called

`quickjs-functions-on-use.patch` leaves the functions inside a function unread until a closure of them is made. Every function at the top of a module gets a closure as the module loads, so QuickJS still read all of those. In an extra window of the app about 21,800 of 32,500 functions never ran, and what was read of them took 7.8 MB of its heap.

Now `js_read_unread_function` reads only what a closure needs: the kind, the name, the numbers of arguments, and the captured variables. `js_read_body` reads the rest, with the variables, constants, code and debug information in a block of their own, before the first call. It is also called where those are used without a call: `toString`, `fileName`, `lineNumber`, writing bytecode, and the JIT's snapshot.

- This applies to mapped code only, as the other patch does: macOS.
- `byte_code_buf` is `NULL` until then. New code in QuickJS that takes the bytecode of a function that may not have run must call `js_read_body` first.
- A failed read (no memory) leaves the function as it was, so the next call tries again.
- It checks the stack before it reads. An error raised in the middle of a read calls `Error.prepareStackTrace`, which may be that same function, half read.
- The table of a chunk's names (`JSUnreadCode`) stays as long as one of its functions is unread. In it, too, a name is read when code that has it is read (`bc_read_unread_atom`); until then its slot holds `JS_ATOM_TAG_INT` and an offset. A third of an extra window's names were only in code that never ran.
- It is a patch of its own in `quickjs-jit-sys`, applied last in `build.rs`: line numbers there must match exactly.

JS heap of the headless app with a chat open: an extra window 46.7 MB before, 42.1 MB after; the first window 52.7 and 48.8 MB.
Reading the names late as well: 42.2 MB before and 40.4 MB after, the first window 48.9 and 47.2 MB.

Test: `cargo test -p nsh-js chunks`.
