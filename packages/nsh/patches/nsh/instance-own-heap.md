# The VM of a closed window gives its memory back

Each instance started by `Instances.start` (`js-instances.patch`) allocates from a heap of its own, which goes right after its QuickJS runtime. In the process's heap its objects lay between everything else, and after closing most of their pages stayed with the app.

- The heap maps its memory itself. A malloc zone of its own was not enough: Apple's allocator keeps most pages of a zone it destroys as free memory of the process, and `malloc_zone_pressure_relief` returns none of them (macOS 27).
- Blocks come from 64 KiB chunks, one size in each, as in `test-heap-at-once.patch`, whose sizes it uses. What describes a chunk lies apart from it, so 16 of QuickJS's 4 KiB arenas fill one. An empty chunk goes back to the system at once, except for a few kept for the next blocks. `vmmap` shows the memory as "Memory Tag 240".
- The app's first instance uses the process's heap as before: it goes with the process.
- The allocator is dropped after `JS_FreeRuntime`, so nothing uses the heap any more. If a runtime were kept by mistake, its heap would stay too.
- Tests' VMs keep the heap of `test-heap-at-once.patch`. Windows has no such heap and is unchanged.

Test: `cargo test -p nsh-js own_heap`. How much memory a closed heap leaves is tested on macOS only.
