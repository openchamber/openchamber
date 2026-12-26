# Patches of NSH's JSX compiler

`series` names the patches in the order they apply, relative to this folder, on the whole NSH workspace of the pinned version. While it is empty, everything uses the released compiler.

The compiler (`crates/nsh-bundler`) sits in finished programs: `live_bundle`, `test_bundle` and `chunk_gates` of the edit loop and the `nsh` CLI. `patches/nsh` never reaches them, because it only patches crates that Cargo compiles into the app. The hash of this list and its patches is the compiler's revision, and [nsh-compiler.sh](../../scripts/nsh-compiler.sh) gives each checkout the programs of its own revision. So an older checkout keeps its compiler, and an engine never gets code that it cannot run.

The compiler checks what it writes against the exports of the `nsh-js` built into it. A patch that calls a new helper of `nsh:rt` needs that helper in both lists. A path after the patch's name takes only those files from it:

    ../nsh/new-helper.patch crates/nsh-js/*
    uses-new-helper.patch

The engine patch lands first or together with the compiler's.

QuickJS (`quickjs-jit-sys`) comes from crates.io. When a patch here names `crates/quickjs-jit-sys`, `compiler.sh` copies the crate into the workspace first. The crate checks a fingerprint of its C sources, so such a patch edits them from its `build.rs`, after that check. `closure-variables-by-name.patch` must leave the bytecode the same to the byte.

[compiler.sh](../../../../tools/nsh-lab/loop/compiler.sh) builds the programs of a list on the build server, before anybody can test or land it. Run it from a checkout there that has the list, and again after an edit of `live_bundle.rs`, `test_bundle.rs` or `chunk_gates.rs`: `tests/install.sh` renews only the released ones. There a missing revision stops the command. On other machines [nsh-compiler-cli.sh](../../scripts/nsh-compiler-cli.sh) builds the CLI alone, from the sources of the release's commit, and `package-macos.mjs` runs it before every package. Without it `scripts/nsh` warns there and goes on with the released CLI: the app is right, only without what the patches save. Nothing on such a machine may be compared for speed with a build that has them.

`loop engine-test nsh-bundler --features bundle --lib jsx::` runs the compiler's own tests with this list from a landing copy, without building the programs.
