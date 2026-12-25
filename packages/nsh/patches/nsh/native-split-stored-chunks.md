# Read a split app's bytecode chunks on first import

`Bundle::read_trusted` of a packaged app read every file of `chunks/` at start and kept the bytes until their import, so a screen nobody opened still cost its size in memory. The chunks now sit in one file, `chunks.nshc`, and `app.json` lists them in order as `"storedChunks": [[id, bytes], ...]`. The app opens that file once and reads a chunk from it when an import first needs it (`Chunk::stored`, `Host::add_chunk_stored`).

- One open file, because an app can be replaced on disk while it runs. Chunk names have no hash, so separate files would link new code into the old app. An update that writes into the same file instead of replacing it is not covered.
- The older form, a `chunks/` folder with its names in `"chunks"`, still loads as before, at start: the Windows and Linux packages use it.
- An import reads all its chunks before QuickJS sees the first. QuickJS keeps a module whose import failed to load, and running it again crashes the process.
- A read that fails rejects the import with a text browsers use, `error loading dynamically imported module`, and the next import reads again.
- A `chunks.nshc` of another size than `app.json` lists stops the start.

The trust rule stays: only the app's own signed resources reach this path.

Tests: `cargo test -p nsh-js a_stored_chunk_is_read`, `cargo test -p nsh-engine --lib --features js chunks_come_from_one_file`.
