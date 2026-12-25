# engine-test-files

The files outside the crates that NSH's own Rust tests read, so that `cargo test` works on the patched sources.

Tests in `nsh-engine`, `nsh-core`, `nsh-base` and the platform crates read a font, the counter example, a GIF and a demo from `tests/compat` and `examples` of NSH's repository. The drag and multi-touch apps of `nsh-testing` import two event cases from `tests/compat`. The published crates do not contain those folders. The engine suite did not compile without the font, and its tests of the counter example failed. Three tests of `nsh-testing` failed on the missing imports.

The patch adds these files of NSH 0.9.0, the font with its license (SIL Open Font License), beside `crates`. A workspace for the tests has to copy the whole patched tree, not only `crates`. Nothing in the app reads them. The patch is not for upstream, where the files are in the repository.
