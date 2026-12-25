# The VM of a closed window gives its memory back

On macOS each instance started by `Instances.start` (`js-instances.patch`) allocates from a malloc zone of its own, destroyed right after its QuickJS runtime. Before, its objects lay in the process's heap between everything else. After closing, most of their pages stayed with the app, and `malloc_zone_pressure_relief` returned none of them (macOS 27).

- The app's first instance uses the process's heap as before: it goes with the process.
- The allocator is dropped after `JS_FreeRuntime`, so nothing uses the zone any more. If a runtime were kept by mistake, its zone would stay too.
- Tests' VMs keep `test-heap-at-once.patch`'s heap. Other systems have no such zones and are unchanged.

Test on macOS: `cargo test -p nsh-js own_heap`.
