# Rust and engine patches

The app stands on a pinned NSH release. We change it with patches and never fork it.

| What | Where |
|---|---|
| Our own Rust | `packages/nsh/ext/openchamber-native`, the terminal in `ext/ghostty-term` |
| Engine patches | `packages/nsh/patches/nsh`, applied in the order of `series` |
| OpenCode client patches | `packages/nsh/patches/opencode-kit`, with a `series` of its own |
| Patches of the JSX compiler | `packages/nsh/patches/nsh-compiler`, [their rules](../../../../packages/nsh/patches/nsh-compiler/README.md) |

A patch outside a `series` is applied by nobody. It is a pull request for the NSH team that the app does not need yet.

## Write a patch

1. `loop sh 'sh packages/nsh/scripts/nsh-patches.sh'` makes the patched sources on the server and prints nothing. They are in `$OPENCHAMBER_NSH_HOME/nsh-patched-VERSION/current/crates`: `loop inspect 'ls -d $OPENCHAMBER_NSH_HOME/nsh-patched-*/current/crates'` names the folder. To read only, use what is there and skip the script. The script overwrites that folder, so copy your edits out before you run it again.
2. Name the file for what it does, without a number: `list-late-rows-below-sticky.patch`. Add its line to `series`. Two authors' additions merge by themselves. The order of old lines is not yours to change.
3. Put a note beside it with the same name and `.md`: what a person saw, the cause in the engine, what the patch changes, and how it is tested. It is also the text of the pull request to the NSH team.
4. A new prop is declared beside the patch in `NAME.d.ts`, because the types come with the pinned release.
5. Put the Rust test of the behavior into the patch itself.

## Prove it

```sh
loop engine-test nsh-base --test base menu      # the crate's tests with your patches; the rest goes to cargo test
loop sh 'cd packages/nsh/ext/openchamber-native && cargo test --lib'      # our own Rust
```

The first run in a copy takes about 5 minutes, later ones 1 to 2. Then one pair of your scenario and the review.

- **A patch that moves text or changes the value of a field gets a Mac trial before landing.** Fonts, input and drawing there are AppKit's, and neither the web pair nor the Linux tests touch them. Ask the owner of the Mac ([Machines](machines.md)).
- A patch only for macOS, iOS, Android or Windows crates needs no web pair, and `land finish` plays none. One that also touches a shared crate does.
- **Windows Rust compiles?** `loop sh '~bohdan/oc-workers/nsh-loop/tools/win-check; echo exit $?'`. Read the printed code, because that of `loop sh` says nothing. About 2 minutes the first time, 30 s after. It checks types of the whole Windows app. It cannot check linking, C code, ARM64, code behind `#[cfg(test)]` or anything at run time. The script lives on the build server only.
- Keep all pending engine changes for one full package per machine. Each one alone costs every platform a compile.

## What it costs

`land finish` starts the compile early, and your change waits outside the rounds until it is done, so nobody waits for you. The patched crates and everything that uses them compile again: a change of `nsh-core` more than one of a widget. The desktop packages compile the same patches once more, each on its own machine.

The disk of the build server fills from compiled Rust. `loop close` a copy with Rust when you stop working on it.
