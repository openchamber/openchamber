# Read a function from the app's file when it is first needed

QuickJS made every function of a module when it read the module's bytecode. The app read about 97,700 at start and used 21,000 of them; on a Mac the bytecode read took 39.5 MB.

A chunk of `chunks.nshc` is now mapped from the file (`map_file` in `nsh-engine`), not copied. QuickJS gets such bytecode with the flag `JS_READ_OBJ_STAYS` and passes over each function inside another one. In the constant pool a `JS_TAG_UNINITIALIZED` value with its offset takes its place. `js_read_function` reads the function before the first instruction that uses it, and leaves the functions inside that one unread in turn. All functions of a chunk share its table of names (`JSUnreadCode`), freed with the last one.

- The mapped pages belong to the file, so macOS does not count them in the app's footprint and can drop them.
- A file is mapped once: each window of `js-instances.patch` reads the bundle again and gets the same mapping. Each used to add one of 39 MB that stayed after the window closed.
- The mapping holds the file that was open at start, so an app replaced while it runs keeps its own code. A mapped file on macOS also keeps its bytes when it is cut short or written over in place. On Linux it does not, and a late read would run whatever is there, so only macOS maps the file.
- Elsewhere, and for bytecode given in memory, everything is read at once as before.
- Damaged bytecode is still refused when the chunk is read: its checksum covers the whole chunk.
- A function is passed over again each time one around it is read. That is nothing at ordinary depths: 0.4 ms for 50 levels, 30 ms for 400.
- The JIT, which this app does not build, sees unread functions as function constants. Before turning it on, give its helper `RESOLVE_CONST` the flags of `FCLOSURE`: it can now throw and allocate.
- `quickjs-jit-sys` checks the fingerprints of its own patches, so `build.rs` applies `read-functions-on-use.patch` after them.

JS heap of the headless app with the shell loaded and no server: 97.9 MB before, 80.1 MB after.

Tests: `cargo test -p nsh-js chunks`, `cargo test -p nsh-engine chunks_come_from_one_file`.
