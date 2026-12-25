# Settle a late import of a module that waited for a top-level `await`

A module without a top-level `await` of its own that imports one with it runs when that import finishes. QuickJS (`js_async_module_execution_fulfilled` in `quickjs.c`) marked it as evaluated but kept `async_evaluation` set. A module loaded later that imports it counted it as still running and waited forever: its `import()` neither resolved nor rejected, and nothing was logged. The specification marks such a module as done. In the app split into chunks this kept the context panels, the dialogs, the session switcher and Mini Chat from opening; one bundle has no late modules.

The crate `quickjs-jit-sys` checks the fingerprints of its own `quickjs.c` patches, so the patch changes the file after them, in `build.rs`. The build stops if the place to change is not there exactly once. The crate has a version of its own, the third word of its line in `patches/nsh/crates`.

Test: `cargo test -p nsh-js a_late_import_does_not_wait`.
