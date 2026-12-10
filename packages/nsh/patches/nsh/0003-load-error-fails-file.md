# Upstream PR: test: Fail a test file that throws while it loads, instead of waiting for it

Ready to open against `longbridge/nsh` (`main`); the patch applies to `v0.9.0` (`git apply 0003-load-error-fails-file.patch`
at the repository root). Before opening: rebase onto `main` and add a case to `crates/nsh-testing/tests` that runs a
file whose imported module awaits at its top level and then throws.

---

**Title:** test: Fail a test file that throws while it loads, instead of waiting for it

When a test file, or a module it imports, throws at its top level, `nsh test` waited for that file forever: no result,
no error line for it, and with `-j` the run never ended. A test file's entry imports the file and then calls the
runner's `run()`. When any module of the file's graph awaits at its top level, the graph evaluates asynchronously,
and a throw during it reaches the VM's error handler as `AppErrorKind::Uncaught`, which `drive` only logs, as it
should for an exception escaping a callback once the tests run. `run()` is never called, so `Done` never comes.

The runner now tells `drive` when the suite starts (`Event::Started`, sent first thing in `run_tests`). An
`Uncaught` error before that is the file failing to load: `run_file` returns it as it returns a `Load` error, so the
file fails with the exception's text and the other files run on. After the suite starts, an `Uncaught` error is
logged as before.

Reproduction (before): a test file `import "./throws"` where `throws.ts` is `await Promise.resolve(); throw new
Error("boom")`, next to an ordinary test file. `nsh test` prints the error twice (`uncaught exception: Error: boom`)
and then nothing; the run does not end. After: `error throws.test.tsx: Error: boom` within a second, the other
file's tests pass, and `nsh test` exits 1.
