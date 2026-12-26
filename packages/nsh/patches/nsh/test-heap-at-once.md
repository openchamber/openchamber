# test-heap-at-once.patch

Gives the JS heap of a headless test back in one piece. Not for upstream as it is.

`nsh test` opens the app anew in each test, and its process ends after the file. On 25 December, in two files of the app's suite, collecting cycles took 24 to 30% of the test host's processor time and freeing objects and atoms at the end another 15 to 20%.

With `NSH_TEST_HEAP=<MiB>` in its environment, a process

- collects while it allocates only once a heap is larger than that. After that collection QuickJS goes on as always (`js-collect-sooner.patch` has the step). Idle collections stay, because views of detached nodes depend on them.
- takes the memory of each VM from a heap of its own (`nsh-js/src/test_heap.rs`) and releases it without visiting the objects when the VM ends. The host's own state is uninstalled before, as always.

Finalizers of what is still alive then do not run. What Rust values inside JS objects own stays until the process ends: in every test the host's shared state with its handles, and in a test that stops in the middle of a download also the open file, whose temporary copy then stays in the folder. So this is only for a process that ends soon. Only builds with debug assertions, such as the test host, read the variable, and nothing but `tools/nsh-lab/loop/tests/engine.py` sets it. WebAssembly does not have this code.

`cargo test -p nsh-js test_heap` checks the heap itself. Every test of the app that ends uses the rest.
